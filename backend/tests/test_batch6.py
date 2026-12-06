"""Batch 6 — project detail data + activity timeline.

Covers: checks series (raw 24h + hourly bucket math), deploys and
commits endpoints (limits, honest provider states, logs URLs),
activity merge order + cursor pagination + kind filters, event
emission (status transitions, incident lifecycle, commit sync
diffing, deploy sync transitions), quick-link URL fields, and
auth/owner isolation on every new route.
"""
from datetime import timedelta

import pytest

from app import activity, config, integrations, poller
from app.db import SessionLocal
from app.localtime import utcnow_naive
from app.models import ActivityEvent, Check, Deploy, Integration, Project, User
from tests.conftest import login, mut_headers, register_and_verify

EMAIL = "batch6@example.com"
OTHER = "batch6-other@example.com"
PASSWORD = "batch6-password-123"


def _user(db, email=EMAIL):
    u = User(email=email, password_hash="x", email_verified=True)
    db.add(u)
    db.commit()
    db.refresh(u)
    return u


def _project(db, user_id, slug="detail", **kw):
    p = Project(user_id=user_id, name=slug.title(), slug=slug, **kw)
    db.add(p)
    db.commit()
    db.refresh(p)
    return p


def _check_row(db, project_id, result, ms, at, status_code=200):
    row = Check(project_id=project_id, result=result, response_ms=ms,
                status_code=status_code, checked_at=at)
    db.add(row)
    db.commit()
    return row


def _auth_client(client, email=EMAIL):
    register_and_verify(client, email, PASSWORD)
    login(client, email, PASSWORD)
    return client


def _api_project(client, name="Detail", **kw):
    body = {"name": name, **kw}
    r = client.post("/api/v1/projects", json=body,
                    headers=mut_headers(client))
    assert r.status_code == 201, r.text
    return r.json()


def _seed_checks(project_id, specs):
    """specs: list of (result, ms, minutes_ago)."""
    now = utcnow_naive()
    with SessionLocal() as db:
        for result, ms, minutes_ago in specs:
            db.add(Check(project_id=project_id, result=result,
                         response_ms=ms, status_code=200,
                         checked_at=now - timedelta(minutes=minutes_ago)))
        db.commit()
    return now


# ------------------------------------------------------------------ #
# Auth + validation                                                   #
# ------------------------------------------------------------------ #

def test_new_endpoints_require_auth(client):
    for path in ("/api/v1/projects/1/checks?range=24h",
                 "/api/v1/projects/1/deploys",
                 "/api/v1/projects/1/commits",
                 "/api/v1/activity"):
        r = client.get(path)
        assert r.status_code == 401, (path, r.text)


def test_bad_range_kind_and_cursor_are_422(client):
    _auth_client(client)
    p = _api_project(client)
    r = client.get(f"/api/v1/projects/{p['id']}/checks?range=3d")
    assert r.status_code == 422
    r = client.get("/api/v1/activity?kind=bogus")
    assert r.status_code == 422
    r = client.get("/api/v1/activity?before=not-a-cursor")
    assert r.status_code == 422


def test_owner_isolation_on_detail_endpoints(client):
    _auth_client(client)
    p = _api_project(client)
    client.post("/api/v1/auth/logout", headers=mut_headers(client))
    _auth_client(client, OTHER)
    for path in (f"/api/v1/projects/{p['id']}/checks?range=24h",
                 f"/api/v1/projects/{p['id']}/deploys",
                 f"/api/v1/projects/{p['id']}/commits"):
        r = client.get(path)
        assert r.status_code == 404, (path, r.text)
    r = client.get("/api/v1/activity")
    assert r.status_code == 200
    assert r.json()["events"] == []


# ------------------------------------------------------------------ #
# Checks series                                                       #
# ------------------------------------------------------------------ #

def test_series_24h_raw_points(client):
    _auth_client(client)
    p = _api_project(client)
    _seed_checks(p["id"], [("up", 120, 30), ("slow", 2500, 20),
                           ("down", None, 10)])
    r = client.get(f"/api/v1/projects/{p['id']}/checks?range=24h")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["bucketed"] is False
    assert body["slow_threshold_ms"] == 2000
    points = body["points"]
    assert [pt["result"] for pt in points] == ["up", "slow", "down"]
    assert points[0]["ms"] == 120
    assert points[2]["ms"] is None


def test_series_7d_hourly_bucket_math(client):
    _auth_client(client)
    p = _api_project(client)
    now = utcnow_naive()
    hour_a = (now - timedelta(hours=3)).replace(minute=0, second=0,
                                                microsecond=0)
    hour_b = (now - timedelta(hours=1)).replace(minute=0, second=0,
                                                microsecond=0)
    with SessionLocal() as db:
        for ms, minute in ((100, 5), (200, 15), (300, 25)):
            db.add(Check(project_id=p["id"], result="up",
                         response_ms=ms, status_code=200,
                         checked_at=hour_a + timedelta(minutes=minute)))
        db.add(Check(project_id=p["id"], result="down",
                     response_ms=None, status_code=None,
                     checked_at=hour_a + timedelta(minutes=35)))
        db.add(Check(project_id=p["id"], result="slow",
                     response_ms=2500, status_code=200,
                     checked_at=hour_b + timedelta(minutes=10)))
        db.commit()

    r = client.get(f"/api/v1/projects/{p['id']}/checks?range=7d")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["bucketed"] is True
    by_t = {pt["t"]: pt for pt in body["points"]}
    a = by_t[hour_a.isoformat() + "Z"]
    assert a["checks"] == 4 and a["up"] == 3 and a["down"] == 1
    assert a["avg_ms"] == 200
    assert a["p95_ms"] == 300
    b = by_t[hour_b.isoformat() + "Z"]
    assert b["slow"] == 1 and b["avg_ms"] == 2500 and b["p95_ms"] == 2500
    # An untouched hour is an explicit gap, never a drawn zero.
    empty = [pt for pt in body["points"] if pt["checks"] == 0]
    assert empty and all(pt["avg_ms"] is None for pt in empty)


def test_series_empty_project_is_honest(client):
    _auth_client(client)
    p = _api_project(client)
    r = client.get(f"/api/v1/projects/{p['id']}/checks?range=24h")
    assert r.json()["points"] == []
    r = client.get(f"/api/v1/projects/{p['id']}/checks?range=30d")
    points = r.json()["points"]
    assert points and all(pt["checks"] == 0 for pt in points)


def test_legacy_checks_list_unchanged(client):
    _auth_client(client)
    p = _api_project(client)
    _seed_checks(p["id"], [("up", 100, 5)])
    r = client.get(f"/api/v1/projects/{p['id']}/checks?limit=5")
    assert r.status_code == 200
    rows = r.json()
    assert isinstance(rows, list) and rows[0]["result"] == "up"


# ------------------------------------------------------------------ #
# Deploys + commits endpoints                                         #
# ------------------------------------------------------------------ #

def test_deploys_endpoint_states_and_logs_url(client, monkeypatch):
    monkeypatch.setattr(config, "RENDER_API_KEY", "")
    _auth_client(client)
    p = _api_project(client)
    now = utcnow_naive()
    with SessionLocal() as db:
        db.add(Integration(project_id=p["id"], provider="render",
                           external_id="srv-abc123xyz0"))
        db.add(Deploy(project_id=p["id"], provider="render",
                      status="failed", commit_sha="abc1234",
                      commit_message="broken build",
                      external_id="dep-1",
                      deployed_at=now - timedelta(hours=2),
                      duration_s=95))
        db.add(Deploy(project_id=p["id"], provider="render",
                      status="live", commit_sha="def5678",
                      commit_message="good build",
                      external_id="dep-2",
                      deployed_at=now - timedelta(hours=1),
                      duration_s=120))
        db.commit()

    r = client.get(f"/api/v1/projects/{p['id']}/deploys")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["render"]["key_configured"] is False
    assert body["render"]["service_id"] == "srv-abc123xyz0"
    assert body["vercel"] == {"connected": False}
    assert [d["status"] for d in body["deploys"]] == ["live", "failed"]
    failed = body["deploys"][1]
    assert failed["logs_url"] == (
        "https://dashboard.render.com/web/srv-abc123xyz0/deploys/dep-1")

    r = client.get(f"/api/v1/projects/{p['id']}/deploys?limit=1")
    assert len(r.json()["deploys"]) == 1


def test_deploys_empty_is_honest(client, monkeypatch):
    monkeypatch.setattr(config, "RENDER_API_KEY", "")
    _auth_client(client)
    p = _api_project(client)
    body = client.get(f"/api/v1/projects/{p['id']}/deploys").json()
    assert body["deploys"] == []
    assert body["render"]["key_configured"] is False
    assert body["render"]["service_id"] is None


def test_commits_endpoint_limit_and_fallback(client):
    _auth_client(client)
    p = _api_project(client, repo_url="https://github.com/Khalid635/rung")
    commits = [{"sha": f"sha{i:04d}", "message": f"commit {i}",
                "author": "Khalid", "date": "2026-12-05T10:00:00Z",
                "url": f"https://github.com/x/y/commit/{i}"}
               for i in range(5)]
    import json as _json
    with SessionLocal() as db:
        db.add(Integration(
            project_id=p["id"], provider="github", last_status="ok",
            payload_json=_json.dumps({
                "repo": "Khalid635/rung", "open_issues": 4,
                "open_prs": 2, "commits": commits,
                "last_commit": commits[0]})))
        db.commit()

    body = client.get(f"/api/v1/projects/{p['id']}/commits?limit=3").json()
    assert body["configured"] is True
    assert body["open_issues"] == 4 and body["open_prs"] == 2
    assert [c["message"] for c in body["commits"]] == [
        "commit 0", "commit 1", "commit 2"]

    # Pre-Batch-6 snapshot: only last_commit stored.
    with SessionLocal() as db:
        row = db.query(Integration).filter_by(
            project_id=p["id"], provider="github").first()
        row.payload_json = _json.dumps({"last_commit": commits[0]})
        db.commit()
    body = client.get(f"/api/v1/projects/{p['id']}/commits").json()
    assert len(body["commits"]) == 1
    assert body["commits"][0]["sha"] == "sha0000"


def test_commits_unconfigured_project(client):
    _auth_client(client)
    p = _api_project(client)
    body = client.get(f"/api/v1/projects/{p['id']}/commits").json()
    assert body["configured"] is False
    assert body["commits"] == []


# ------------------------------------------------------------------ #
# Event emission                                                      #
# ------------------------------------------------------------------ #

def _outcome(result, ms=100, status=200):
    return {"result": result, "status_code": status,
            "response_ms": ms, "note": None}


def _events(db, project_id, kind=None):
    q = db.query(ActivityEvent).filter_by(project_id=project_id)
    if kind:
        q = q.filter_by(kind=kind)
    return q.order_by(ActivityEvent.id).all()


def test_status_transitions_emit_events(db):
    user = _user(db)
    project = _project(db, user.id)
    poller.write_check(db, project, _outcome("up"))
    assert _events(db, project.id) == []  # first check = baseline
    poller.write_check(db, project, _outcome("down", ms=None, status=None))
    poller.write_check(db, project, _outcome("down", ms=None, status=None))
    poller.write_check(db, project, _outcome("slow", ms=2600))
    poller.write_check(db, project, _outcome("up", ms=90))
    kinds = [e.kind for e in _events(db, project.id)]
    assert "status_down" in kinds
    assert "status_slow" in kinds
    assert "status_recovered" in kinds
    # The two consecutive downs also opened an incident; the slow
    # check resolved it.
    assert "incident_opened" in kinds
    assert "incident_resolved" in kinds


def test_incident_escalation_emits_event(db):
    user = _user(db)
    project = _project(db, user.id)
    for _ in range(3):
        poller.write_check(db, project, _outcome("slow", ms=3000))
    for _ in range(2):
        poller.write_check(db, project, _outcome("down", ms=None,
                                                 status=None))
    kinds = [e.kind for e in _events(db, project.id)]
    assert kinds.count("incident_opened") == 1
    assert "incident_escalated" in kinds


def _fake_github(commits):
    def fake_get(path):
        if path == "/repos/Khalid635/rung":
            return 200, {"html_url": "https://github.com/Khalid635/rung",
                         "default_branch": "main",
                         "pushed_at": "2026-12-06T10:00:00Z",
                         "open_issues_count": 1}
        if path.startswith("/repos/Khalid635/rung/commits"):
            return 200, [
                {"sha": sha, "html_url": f"https://github.com/x/{sha}",
                 "commit": {"message": msg,
                            "author": {"name": "Khalid",
                                       "date": "2026-12-06T09:00:00Z"}}}
                for sha, msg in commits]
        if path.startswith("/repos/Khalid635/rung/pulls"):
            return 200, []
        raise AssertionError(path)
    return fake_get


def test_github_sync_commit_events_diffed(db, monkeypatch):
    user = _user(db)
    project = _project(db, user.id,
                       repo_url="https://github.com/Khalid635/rung")
    monkeypatch.setattr(integrations, "github_get",
                        _fake_github([("aaaa1111bbbb", "first")]))
    integrations.sync_github(db, project)
    assert _events(db, project.id, "commit") == []  # baseline only

    monkeypatch.setattr(integrations, "github_get", _fake_github(
        [("cccc2222dddd", "second"), ("aaaa1111bbbb", "first")]))
    integrations.sync_github(db, project)
    events = _events(db, project.id, "commit")
    assert len(events) == 1
    assert "second" in events[0].title

    integrations.sync_github(db, project)  # same head: no duplicate
    assert len(_events(db, project.id, "commit")) == 1

    out = integrations.commits_out(db, project, 5)
    assert [c["message"] for c in out["commits"]] == ["second", "first"]


def test_render_sync_deploy_events(db, monkeypatch):
    monkeypatch.setattr(config, "RENDER_API_KEY", "test-key")
    user = _user(db)
    project = _project(db, user.id)
    row = integrations.get_or_create(db, project.id, "render")
    row.external_id = "srv-test123456"
    db.commit()

    def payload(status):
        return [{"deploy": {
            "id": "dep-9", "status": status,
            "commit": {"id": "abc1234", "message": "ship it"},
            "createdAt": "2026-12-06T10:00:00Z",
            "finishedAt": "2026-12-06T10:02:00Z"}}]

    monkeypatch.setattr(integrations, "render_get",
                        lambda path: (200, payload("live")))
    integrations.sync_render(db, project)
    events = _events(db, project.id, "deploy_live")
    assert len(events) == 1

    integrations.sync_render(db, project)  # unchanged: no duplicate
    assert len(_events(db, project.id, "deploy_live")) == 1

    monkeypatch.setattr(integrations, "render_get",
                        lambda path: (200, payload("build_failed")))
    integrations.sync_render(db, project)
    assert len(_events(db, project.id, "deploy_failed")) == 1


# ------------------------------------------------------------------ #
# Activity timeline API                                               #
# ------------------------------------------------------------------ #

def test_activity_order_pagination_and_filter(client):
    _auth_client(client)
    p = _api_project(client)
    now = utcnow_naive()
    with SessionLocal() as db:
        project = db.query(Project).get(p["id"])
        activity.emit(db, project, "commit", "P: older commit",
                      occurred_at=now - timedelta(hours=5))
        activity.emit(db, project, "deploy_live", "P deployed",
                      occurred_at=now - timedelta(hours=3))
        activity.emit(db, project, "incident_opened", "P went down",
                      occurred_at=now - timedelta(hours=1))
        activity.emit(db, project, "status_recovered",
                      "P responding again",
                      occurred_at=now - timedelta(hours=1))
        db.commit()

    body = client.get("/api/v1/activity?limit=2").json()
    assert [e["kind"] for e in body["events"]] == [
        "status_recovered", "incident_opened"]  # same time: id desc
    assert body["next_cursor"]

    page2 = client.get(
        f"/api/v1/activity?limit=2&before={body['next_cursor']}").json()
    assert [e["kind"] for e in page2["events"]] == [
        "deploy_live", "commit"]
    assert page2["next_cursor"] is None

    commits = client.get("/api/v1/activity?kind=commits").json()
    assert [e["kind"] for e in commits["events"]] == ["commit"]
    assert commits["events"][0]["project_name"] == "Detail"


def test_manual_resolve_emits_activity_event(client):
    _auth_client(client)
    p = _api_project(client)
    with SessionLocal() as db:
        project = db.query(Project).get(p["id"])
        poller.write_check(db, project, _outcome("down", ms=None,
                                                 status=None))
        poller.write_check(db, project, _outcome("down", ms=None,
                                                 status=None))
    incidents = client.get("/api/v1/incidents").json()["incidents"]
    assert len(incidents) == 1
    r = client.post(f"/api/v1/incidents/{incidents[0]['id']}/resolve",
                    json={}, headers=mut_headers(client))
    assert r.status_code == 200, r.text
    events = client.get("/api/v1/activity?kind=incidents").json()["events"]
    kinds = [e["kind"] for e in events]
    assert "incident_opened" in kinds
    assert "incident_resolved" in kinds
    resolved = [e for e in events if e["kind"] == "incident_resolved"][0]
    assert "incident resolved" in resolved["title"]


# ------------------------------------------------------------------ #
# Quick-link URL fields                                               #
# ------------------------------------------------------------------ #

def test_quick_link_urls_roundtrip_and_validation(client):
    _auth_client(client)
    p = _api_project(
        client,
        host_dashboard_url="https://dashboard.render.com/web/srv-x",
        logs_url="https://dashboard.render.com/web/srv-x/logs",
        db_console_url="https://console.neon.tech/app/projects/x")
    assert p["host_dashboard_url"].endswith("/srv-x")
    assert p["db_console_url"].startswith("https://console.neon.tech")

    r = client.patch(f"/api/v1/projects/{p['id']}",
                     json={"logs_url": "not-a-url"},
                     headers=mut_headers(client))
    assert r.status_code == 422

    r = client.patch(f"/api/v1/projects/{p['id']}",
                     json={"logs_url": None},
                     headers=mut_headers(client))
    assert r.status_code == 200
    assert r.json()["logs_url"] is None
