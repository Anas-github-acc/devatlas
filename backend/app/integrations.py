"""Integrations (Batch 5) — read-only GitHub + Render sync.

Groundwork scope: one server-side token per provider (environment),
per-project sync state stored on the integrations row, Render
deploys mirrored into the deploys table. Per-project encrypted
keys (the Batch 1 schema intent) come later; nothing here ever
returns a token to the client.

Failure doctrine: a sync that fails is a *state*, not a 500. The
row records last_status/last_error and the endpoint returns the
state so the UI can show it honestly.
"""
import json
import re
from datetime import datetime, timezone

import httpx
from sqlalchemy.orm import Session

from . import config
from .models import Deploy, Integration, Project

GITHUB_API = "https://api.github.com"
RENDER_API = "https://api.render.com/v1"
_TIMEOUT = httpx.Timeout(15.0, connect=5.0)

RENDER_SERVICE_ID_RE = re.compile(r"^srv-[a-z0-9]{10,}$")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


# ------------------------------------------------------------------ #
# Row helpers                                                         #
# ------------------------------------------------------------------ #

def get_or_create(db: Session, project_id: int, provider: str) -> Integration:
    row = (
        db.query(Integration)
        .filter_by(project_id=project_id, provider=provider)
        .first()
    )
    if row is None:
        row = Integration(project_id=project_id, provider=provider)
        db.add(row)
        db.flush()
    return row


def parse_github_repo(repo_url: str | None) -> str | None:
    """'https://github.com/Khalid635/rung' -> 'Khalid635/rung'."""
    if not repo_url:
        return None
    m = re.search(r"github\.com[/:]([^/\s]+)/([^/\s#?]+)", repo_url)
    if not m:
        return None
    owner, repo = m.group(1), m.group(2)
    if repo.endswith(".git"):
        repo = repo[:-4]
    if not owner or not repo:
        return None
    return f"{owner}/{repo}"


# ------------------------------------------------------------------ #
# Provider fetchers (module-level so tests can monkeypatch them)      #
# ------------------------------------------------------------------ #

def github_get(path: str) -> tuple[int, object]:
    """GET a GitHub API path. Returns (status, parsed json or None)."""
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "DevAtlas/1.0",
    }
    if config.GITHUB_TOKEN:
        headers["Authorization"] = f"Bearer {config.GITHUB_TOKEN}"
    try:
        with httpx.Client(timeout=_TIMEOUT, follow_redirects=True) as client:
            resp = client.get(f"{GITHUB_API}{path}", headers=headers)
    except httpx.HTTPError:
        return 0, None
    try:
        return resp.status_code, resp.json()
    except ValueError:
        return resp.status_code, None


def render_get(path: str) -> tuple[int, object]:
    """GET a Render API path with the env key. (status, json or None)."""
    headers = {
        "Accept": "application/json",
        "Authorization": f"Bearer {config.RENDER_API_KEY}",
    }
    try:
        with httpx.Client(timeout=_TIMEOUT, follow_redirects=True) as client:
            resp = client.get(f"{RENDER_API}{path}", headers=headers)
    except httpx.HTTPError:
        return 0, None
    try:
        return resp.status_code, resp.json()
    except ValueError:
        return resp.status_code, None


# ------------------------------------------------------------------ #
# Sync                                                                #
# ------------------------------------------------------------------ #

def _finish(row: Integration, status: str, error: str | None = None) -> None:
    row.last_status = status
    row.last_error = error
    row.last_synced_at = _now()


def sync_github(db: Session, project: Project) -> Integration:
    row = get_or_create(db, project.id, "github")
    repo = parse_github_repo(project.repo_url)
    if repo is None:
        _finish(row, "no_repo", "No GitHub repo URL on this project.")
        db.commit()
        return row
    row.external_id = repo

    status, data = github_get(f"/repos/{repo}")
    if status == 0:
        _finish(row, "error", "GitHub did not answer (network or timeout).")
        db.commit()
        return row
    if status == 404:
        _finish(
            row, "error",
            "Repository not found — deleted, renamed, or private "
            "without token access.",
        )
        db.commit()
        return row
    if status in (401, 403):
        _finish(
            row, "error",
            "GitHub rejected the request (token invalid or rate limit).",
        )
        db.commit()
        return row
    if status != 200 or not isinstance(data, dict):
        _finish(row, "error", f"GitHub returned HTTP {status}.")
        db.commit()
        return row

    payload: dict = {
        "repo": repo,
        "html_url": data.get("html_url"),
        "default_branch": data.get("default_branch"),
        "pushed_at": data.get("pushed_at"),
        "open_issues": data.get("open_issues_count"),
        "authenticated": bool(config.GITHUB_TOKEN),
    }

    c_status, commits = github_get(f"/repos/{repo}/commits?per_page=1")
    if c_status == 200 and isinstance(commits, list) and commits:
        top = commits[0]
        commit = top.get("commit") or {}
        author = commit.get("author") or {}
        payload["last_commit"] = {
            "sha": (top.get("sha") or "")[:7],
            "message": ((commit.get("message") or "").splitlines() or [""])[0][:200],
            "author": author.get("name"),
            "date": author.get("date"),
            "url": top.get("html_url"),
        }

    p_status, pulls = github_get(f"/repos/{repo}/pulls?state=open&per_page=100")
    if p_status == 200 and isinstance(pulls, list):
        payload["open_prs"] = len(pulls)

    row.payload_json = json.dumps(payload)
    _finish(row, "ok")
    db.commit()
    return row


_RENDER_STATUS = {
    "live": "live",
    "build_failed": "failed",
    "update_failed": "failed",
    "canceled": "failed",
    "building": "building",
    "deploying": "building",
    "created": "building",
    "queued": "building",
}


def _parse_render_time(value: object) -> datetime | None:
    if not isinstance(value, str) or not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


def sync_render(db: Session, project: Project) -> Integration:
    row = get_or_create(db, project.id, "render")
    if not config.RENDER_API_KEY:
        _finish(
            row, "not_configured",
            "RENDER_API_KEY is not set in the backend environment.",
        )
        db.commit()
        return row
    if not row.external_id:
        _finish(row, "needs_service_id", "No Render service ID set yet.")
        db.commit()
        return row

    status, data = render_get(
        f"/services/{row.external_id}/deploys?limit=10"
    )
    if status == 0:
        _finish(row, "error", "Render did not answer (network or timeout).")
        db.commit()
        return row
    if status == 404:
        _finish(row, "error", "Render service not found for that ID.")
        db.commit()
        return row
    if status in (401, 403):
        _finish(row, "error", "Render rejected the API key.")
        db.commit()
        return row
    if status != 200 or not isinstance(data, list):
        _finish(row, "error", f"Render returned HTTP {status}.")
        db.commit()
        return row

    synced = 0
    for entry in data:
        deploy = (entry or {}).get("deploy") or {}
        ext_id = deploy.get("id")
        if not ext_id:
            continue
        commit = deploy.get("commit") or {}
        created = _parse_render_time(deploy.get("createdAt"))
        finished = _parse_render_time(deploy.get("finishedAt"))
        duration = None
        if created and finished:
            duration = max(0, int((finished - created).total_seconds()))
        existing = (
            db.query(Deploy)
            .filter_by(project_id=project.id, provider="render",
                       external_id=ext_id)
            .first()
        )
        values = dict(
            status=_RENDER_STATUS.get(deploy.get("status") or "", "building"),
            commit_sha=(commit.get("id") or "")[:7] or None,
            commit_message=((commit.get("message") or "").splitlines() or [None])[0],
            deployed_at=finished or created,
            duration_s=duration,
        )
        if existing is None:
            db.add(Deploy(project_id=project.id, provider="render",
                          external_id=ext_id, **values))
        else:
            for key, value in values.items():
                setattr(existing, key, value)
        synced += 1

    row.payload_json = json.dumps({"service_id": row.external_id,
                                   "deploys_synced": synced})
    _finish(row, "ok")
    db.commit()
    return row


# ------------------------------------------------------------------ #
# Serializers                                                         #
# ------------------------------------------------------------------ #

def _payload(row: Integration | None) -> dict | None:
    if row is None or not row.payload_json:
        return None
    try:
        parsed = json.loads(row.payload_json)
        return parsed if isinstance(parsed, dict) else None
    except ValueError:
        return None


def github_out(db: Session, project: Project) -> dict:
    row = (
        db.query(Integration)
        .filter_by(project_id=project.id, provider="github")
        .first()
    )
    repo = parse_github_repo(project.repo_url)
    return {
        "provider": "github",
        "repo": repo,
        "configured": repo is not None,
        "authenticated": bool(config.GITHUB_TOKEN),
        "last_status": row.last_status if row else None,
        "last_error": row.last_error if row else None,
        "last_synced_at": _iso(row.last_synced_at) if row else None,
        "data": _payload(row),
    }


def render_out(db: Session, project: Project) -> dict:
    row = (
        db.query(Integration)
        .filter_by(project_id=project.id, provider="render")
        .first()
    )
    deploys = (
        db.query(Deploy)
        .filter_by(project_id=project.id, provider="render")
        .order_by(Deploy.deployed_at.desc(), Deploy.id.desc())
        .limit(10)
        .all()
    )
    return {
        "provider": "render",
        "key_configured": bool(config.RENDER_API_KEY),
        "service_id": row.external_id if row else None,
        "last_status": row.last_status if row else None,
        "last_error": row.last_error if row else None,
        "last_synced_at": _iso(row.last_synced_at) if row else None,
        "deploys": [
            {
                "id": d.id,
                "status": d.status,
                "commit_sha": d.commit_sha,
                "commit_message": d.commit_message,
                "deployed_at": _iso(d.deployed_at),
                "duration_s": d.duration_s,
            }
            for d in deploys
        ],
    }
