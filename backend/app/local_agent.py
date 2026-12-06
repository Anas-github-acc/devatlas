"""DevAtlas local agent — Batch 7 (plan §7/§10).

The owner's laptop sits behind CGNAT with no public IP, so the
backend cannot probe localhost services (n8n, Canvix, order-app…).
A small agent on the laptop pushes reports instead. This module
owns the server side:

- Token issue/verify. The raw token is shown to the owner once;
  only its SHA-256 hash is stored (same discipline as refresh
  tokens). Verification is a hash lookup + constant-time compare.
- Report processing. The agent sends raw probe facts (reachable?
  HTTP status? response ms?); classification happens HERE, with
  the same rules the poller uses (status >= 500 = down, slower
  than the service's slow_ms = slow), so there is one source of
  truth for what "slow" means. Accepted outcomes are written
  through poller.write_check, so incidents, activity events and
  uptime treat local services exactly like polled projects.
- Staleness. An agent that has not reported inside STALE_AFTER_S
  is "laptop off": its projects read grey, never down (plan §7).
  No checks are written while an agent is silent, so no incident
  can open or resolve on missing data — the last known state
  simply ages, and the UI says so.
"""
import hashlib
import hmac
import json
import secrets
from datetime import timedelta

from sqlalchemy.orm import Session

from . import poller
from .localtime import utcnow_naive
from .models import LocalAgent, LocalService, Project

# The agent reports every ~60 s. Five missed reports = the laptop
# is asleep/off (or the agent died) — grey, not down.
REPORT_INTERVAL_S = 60
STALE_AFTER_S = 300

SERVICE_KINDS = ("http", "tcp")


def _hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def issue_token(db: Session, user_id: int, name: str) -> tuple[LocalAgent, str]:
    """Create an agent and its one-time-visible token. Caller
    commits. The raw token is returned here and never stored."""
    raw = secrets.token_urlsafe(32)
    agent = LocalAgent(user_id=user_id, name=name,
                       token_hash=_hash_token(raw))
    db.add(agent)
    db.flush()
    return agent, raw


def authenticate(db: Session, raw_token: str | None) -> LocalAgent | None:
    """Resolve a bearer token to its agent, or None. One generic
    failure for every bad token (no oracle)."""
    if not raw_token:
        return None
    agent = (db.query(LocalAgent)
             .filter_by(token_hash=_hash_token(raw_token))
             .first())
    if agent is None:
        return None
    if not hmac.compare_digest(agent.token_hash, _hash_token(raw_token)):
        return None
    return agent


def is_stale(agent: LocalAgent, now=None) -> bool:
    """True when the agent has never reported or its last report is
    older than the stale window — the "laptop off" state."""
    if agent.last_seen_at is None:
        return True
    now = now or utcnow_naive()
    return now - agent.last_seen_at > timedelta(seconds=STALE_AFTER_S)


def classify_report(service: LocalService, item: dict) -> dict:
    """Turn one agent probe fact into a poller outcome.

    The agent reports facts, not verdicts: `reachable` (a TCP
    connect / HTTP response happened), `status_code` (HTTP only),
    `response_ms`, `note`. Rules mirror poller.classify:
    - not reachable -> down
    - HTTP with expected_status set: up only on that exact status
      (slow past slow_ms), anything else down
    - HTTP otherwise: status >= 500 -> down; ms > slow_ms -> slow
    - TCP reachable: up, or slow past slow_ms
    """
    reachable = bool(item.get("reachable"))
    status_code = item.get("status_code")
    ms = item.get("response_ms")
    note = (item.get("note") or "")[:500] or None
    if not reachable:
        return {"result": "down", "status_code": None,
                "response_ms": None,
                "note": note or "Local probe failed"}
    if service.kind == "http" and status_code is not None:
        if service.expected_status is not None:
            if status_code != service.expected_status:
                return {"result": "down", "status_code": status_code,
                        "response_ms": ms,
                        "note": note or
                        f"Expected HTTP {service.expected_status}"}
        elif status_code >= 500:
            return {"result": "down", "status_code": status_code,
                    "response_ms": ms, "note": note}
    result = "slow" if (ms is not None and ms > service.slow_ms) else "up"
    return {"result": result, "status_code": status_code,
            "response_ms": ms, "note": note}


def process_report(db: Session, agent: LocalAgent, payload: dict) -> dict:
    """Accept one agent report: stamp last_seen, store the host
    snapshot, write a Check per known enabled service. Unknown
    slugs are reported back as rejected (config drift must not
    kill reporting) and disabled services are skipped silently.
    Caller commits."""
    now = utcnow_naive()
    agent.last_seen_at = now
    hostname = (payload.get("hostname") or "")[:200]
    if hostname:
        agent.hostname = hostname
    version = (payload.get("agent_version") or "")[:50]
    if version:
        agent.agent_version = version
    host = payload.get("host")
    if isinstance(host, dict):
        agent.last_host_json = json.dumps(host)[:4000]

    services = {s.slug: s for s in
                db.query(LocalService).filter_by(agent_id=agent.id).all()}
    accepted = 0
    rejected = []
    for item in payload.get("services") or []:
        slug = item.get("slug")
        service = services.get(slug)
        if service is None:
            rejected.append(slug)
            continue
        if not service.enabled:
            continue
        project = db.get(Project, service.project_id)
        if project is None or project.archived:
            rejected.append(slug)
            continue
        outcome = classify_report(service, item)
        poller.write_check(db, project, outcome, source="agent")
        accepted += 1
    return {"accepted": accepted, "rejected": rejected,
            "server_time": now.isoformat() + "Z",
            "next_interval_s": REPORT_INTERVAL_S,
            "stale_after_s": STALE_AFTER_S}


def service_for_project(db: Session, project_id: int) -> LocalService | None:
    return (db.query(LocalService)
            .filter_by(project_id=project_id)
            .first())


def local_info(db: Session, project: Project, now=None) -> dict | None:
    """The `local` block overview/status payloads carry for an
    agent-monitored project; None for plain projects."""
    service = service_for_project(db, project.id)
    if service is None:
        return None
    agent = db.get(LocalAgent, service.agent_id)
    if agent is None:
        return None
    now = now or utcnow_naive()
    return {
        "agent_id": agent.id,
        "agent_name": agent.name,
        "agent_last_seen_at": (agent.last_seen_at.isoformat() + "Z"
                               if agent.last_seen_at else None),
        "agent_stale": is_stale(agent, now),
        "stale_after_s": STALE_AFTER_S,
        "service_id": service.id,
        "service_slug": service.slug,
        "service_name": service.name,
        "kind": service.kind,
        "target": (f"{service.host}:{service.port}{service.path}"
                   if service.kind == "http"
                   else f"{service.host}:{service.port}"),
        "enabled": service.enabled,
    }


def local_bucket(info: dict | None, latest_result: str | None) -> str | None:
    """Overview bucket for an agent-monitored project, or None when
    the project is not agent-monitored. A stale agent is always
    "laptop_off" — the last check is history, not current truth."""
    if info is None:
        return None
    if info["agent_stale"]:
        return "laptop_off"
    if latest_result == "down":
        return "down"
    if latest_result in ("slow", "cold-start"):
        return "warning"
    if latest_result == "up":
        return "live"
    return "local_only"  # agent fresh, no report for this service yet
