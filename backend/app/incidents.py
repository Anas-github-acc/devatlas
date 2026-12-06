"""DevAtlas incidents — Batch 4.

An incident is a down (or degraded) period derived from the status
engine's check stream. The rules are deliberately small and
predictable, so the Incidents page never surprises:

- OPEN (kind "down"): 2 consecutive "down" checks. One failed check
  is a blip; two in a row is an outage (the plan's rule since
  Batch 1's model docstring).
- OPEN (kind "slow"): 3 consecutive "slow" checks with no "down"
  in between — the service answers, but badly. One slow check is
  noise; three is degradation.
- ESCALATE: an open "slow" incident whose project then fails 2
  checks in a row becomes kind "down" (same incident, escalated_at
  stamped) — one outage, one row, honest history.
- AUTO-RESOLVE: a "down" incident resolves on the first check that
  answers (up / slow / cold-start — the service is back, even if
  slow). A "slow" incident resolves on up / cold-start only;
  continued slowness keeps it open.
- ACKNOWLEDGE: open -> acknowledged. Ack changes who is on it, not
  the lifecycle: auto-resolve still applies.
- MANUAL RESOLVE: open/acknowledged -> resolved with
  resolution="manual". A manually resolved incident does NOT reopen
  during the same failure run: an incident opens only when its
  qualifying run STARTED after the previous incident ended. The
  next recovery + fresh failure run opens a new incident.

started_at is the first check of the qualifying run (the outage
began then, not when the second failure confirmed it). All event
times come from check rows, never from wall-clock "now", so the
backfill script can replay history through the exact same code.

Incidents are owner-scoped through projects.user_id — there is no
user_id column here by design; every query joins Project.
"""
from datetime import timedelta

from sqlalchemy.orm import Session

from . import activity
from .localtime import utcnow_naive
from .models import Check, Incident, Project

DOWN_RUN = 2
SLOW_RUN = 3

ACTIVE_STATUSES = ("open", "acknowledged")
INCIDENT_STATUSES = ("open", "acknowledged", "resolved")
INCIDENT_KINDS = ("down", "slow")


# ---------------------------------------------------------------------------
# Run analysis
# ---------------------------------------------------------------------------

def _trailing_run(db: Session, project_id: int, result: str,
                  limit: int = 100) -> tuple[int, object]:
    """(count, first_checked_at) of the trailing run of `result`
    checks ending at the latest check. (0, None) when the latest
    check is not `result`."""
    rows = (db.query(Check)
            .filter_by(project_id=project_id)
            .order_by(Check.checked_at.desc(), Check.id.desc())
            .limit(limit).all())
    count = 0
    first_at = None
    for row in rows:
        if row.result == result:
            count += 1
            first_at = row.checked_at
        else:
            break
    return count, first_at


def active_incident(db: Session, project_id: int) -> Incident | None:
    """The project's open/acknowledged incident, if any. At most one
    can exist: evaluate() never opens a second while one is active."""
    return (db.query(Incident)
            .filter(Incident.project_id == project_id,
                    Incident.status.in_(ACTIVE_STATUSES))
            .order_by(Incident.started_at.desc(), Incident.id.desc())
            .first())


def _last_ended_at(db: Session, project_id: int):
    row = (db.query(Incident.ended_at)
           .filter(Incident.project_id == project_id,
                   Incident.ended_at.isnot(None))
           .order_by(Incident.ended_at.desc())
           .first())
    return row[0] if row else None


# ---------------------------------------------------------------------------
# Lifecycle
# ---------------------------------------------------------------------------

def _open(db: Session, project: Project, kind: str, started_at,
          check: Check) -> Incident:
    if kind == "down":
        detail = (f"HTTP {check.status_code}" if check.status_code
                  else (check.note or "no response"))
        summary = f"Down — {detail}"[:500]
    else:
        summary = "Slow responses (over the 2 s threshold)"
    inc = Incident(
        project_id=project.id,
        started_at=started_at,
        status="open",
        trigger=kind,
        summary=summary,
    )
    db.add(inc)
    db.flush()
    activity.emit_incident_opened(db, project, inc)
    return inc


def resolve(incident: Incident, at, resolution: str,
            note: str | None = None) -> Incident:
    """Close an incident. `at` is the event time (a check time for
    auto-resolve, now for manual). Duration is derived, never
    accepted from a client."""
    incident.status = "resolved"
    incident.ended_at = at
    incident.duration_s = max(
        0, int((at - incident.started_at).total_seconds()))
    incident.resolution = resolution
    if note:
        base = incident.summary or ""
        incident.summary = (f"{base} · {note}" if base else note)[:500]
    return incident


def acknowledge(incident: Incident, user_id: int, at=None) -> Incident:
    incident.status = "acknowledged"
    incident.acknowledged_at = at or utcnow_naive()
    incident.acknowledged_by = user_id
    return incident


def evaluate(db: Session, project: Project, check: Check) -> Incident | None:
    """Run the incident rules for one freshly written check. Called
    by poller.write_check inside the same transaction (the caller
    commits). Returns the incident touched, if any.

    The check row must already be flushed so run queries see it.
    """
    result = check.result
    if result == "not_checked":
        return None

    inc = active_incident(db, project.id)

    if result in ("up", "cold-start"):
        if inc is not None:
            resolved = resolve(inc, check.checked_at, "recovered")
            activity.emit_incident_resolved(db, project, resolved)
            return resolved
        return None

    if result == "slow":
        if inc is not None and inc.trigger == "down":
            # The service answers again — the outage is over even
            # though it is slow. A fresh slow run may open a slow
            # incident later on its own merits.
            resolved = resolve(inc, check.checked_at, "recovered")
            activity.emit_incident_resolved(db, project, resolved)
            return resolved
        if inc is not None:
            return None  # slow incident continues
        run, run_start = _trailing_run(db, project.id, "slow")
        if run >= SLOW_RUN and _run_is_new(db, project.id, run_start):
            return _open(db, project, "slow", run_start, check)
        return None

    if result == "down":
        run, run_start = _trailing_run(db, project.id, "down")
        if run < DOWN_RUN:
            return None
        if inc is not None:
            if inc.trigger == "slow":
                inc.trigger = "down"
                inc.escalated_at = check.checked_at
                detail = (f"HTTP {check.status_code}"
                          if check.status_code
                          else (check.note or "no response"))
                inc.summary = f"Down — {detail}"[:500]
                activity.emit_incident_escalated(db, project, inc)
                return inc
            return None  # down incident already open
        if _run_is_new(db, project.id, run_start):
            return _open(db, project, "down", run_start, check)
        return None

    return None


def _run_is_new(db: Session, project_id: int, run_start) -> bool:
    """True when the qualifying run began after the last incident
    ended — the manual-resolve guard (see module docstring)."""
    if run_start is None:
        return False
    last_ended = _last_ended_at(db, project_id)
    return last_ended is None or run_start > last_ended


# ---------------------------------------------------------------------------
# Queries (owner-scoped through Project)
# ---------------------------------------------------------------------------

def list_incidents(db: Session, user_id: int, status: str = "all",
                   project_id: int | None = None,
                   limit: int = 100) -> list:
    """Incidents for one owner: active first (newest first), then
    resolved (newest first). status: all | active | open |
    acknowledged | resolved."""
    from sqlalchemy import case

    q = (db.query(Incident, Project)
         .join(Project, Project.id == Incident.project_id)
         .filter(Project.user_id == user_id))
    if project_id is not None:
        q = q.filter(Incident.project_id == project_id)
    if status == "active":
        q = q.filter(Incident.status.in_(ACTIVE_STATUSES))
    elif status in INCIDENT_STATUSES:
        q = q.filter(Incident.status == status)
    active_rank = case(
        (Incident.status.in_(ACTIVE_STATUSES), 0), else_=1)
    return (q.order_by(active_rank, Incident.started_at.desc(),
                       Incident.id.desc())
            .limit(limit).all())


def get_incident(db: Session, user_id: int,
                 incident_id: int) -> tuple | None:
    """(Incident, Project) or None — a foreign id is a 404 at the
    endpoint, never a hint that the row exists."""
    return (db.query(Incident, Project)
            .join(Project, Project.id == Incident.project_id)
            .filter(Incident.id == incident_id,
                    Project.user_id == user_id)
            .first())


def incident_checks(db: Session, incident: Incident,
                    limit: int = 50) -> list:
    """Checks inside the incident window (detail view)."""
    q = (db.query(Check)
         .filter(Check.project_id == incident.project_id,
                 Check.checked_at >= incident.started_at)
         .order_by(Check.checked_at.asc(), Check.id.asc()))
    if incident.ended_at is not None:
        q = q.filter(Check.checked_at <= incident.ended_at)
    return q.limit(limit).all()


def summary(db: Session, user_id: int, now=None) -> dict:
    """Headline counts for the Incidents page + sidebar badge.
    MTTR is the mean duration of incidents resolved in the last
    7 days — null when none resolved (never a fake 0)."""
    from sqlalchemy import func

    now = now or utcnow_naive()
    base = (db.query(Incident)
            .join(Project, Project.id == Incident.project_id)
            .filter(Project.user_id == user_id))

    def count(*filters):
        return base.filter(*filters).count()

    open_n = count(Incident.status == "open")
    ack_n = count(Incident.status == "acknowledged")
    resolved_24h = count(
        Incident.status == "resolved",
        Incident.ended_at >= now - timedelta(hours=24))
    week = now - timedelta(days=7)
    resolved_7d = count(
        Incident.status == "resolved", Incident.ended_at >= week)
    opened_7d = count(Incident.started_at >= week)
    mttr = (base.with_entities(func.avg(Incident.duration_s))
            .filter(Incident.status == "resolved",
                    Incident.ended_at >= week,
                    Incident.duration_s.isnot(None))
            .scalar())

    # Projects whose latest check is "down" right now. Local-only
    # projects count only when an agent is actively reporting
    # them (Batch 7): a stale agent's last "down" is history, not
    # a current outage — the laptop is off, not the service.
    from . import local_agent as _la
    from .models import LocalService

    latest = (db.query(Check.project_id,
                       func.max(Check.checked_at).label("last"))
              .group_by(Check.project_id).subquery())
    down_rows = (db.query(Check, Project)
                .join(latest,
                      (latest.c.project_id == Check.project_id)
                      & (latest.c.last == Check.checked_at))
                .join(Project, Project.id == Check.project_id)
                .filter(Project.user_id == user_id,
                        Project.archived.is_(False),
                        Check.result == "down")
                .all())
    down_now = 0
    for _check, project in down_rows:
        if not project.local_only:
            down_now += 1
            continue
        service = (db.query(LocalService)
                   .filter_by(project_id=project.id).first())
        if service is None:
            continue
        from .models import LocalAgent
        agent = db.get(LocalAgent, service.agent_id)
        if agent is not None and not _la.is_stale(agent, now):
            down_now += 1

    return {
        "open": open_n,
        "acknowledged": ack_n,
        "active": open_n + ack_n,
        "down_now": down_now,
        "resolved_24h": resolved_24h,
        "resolved_7d": resolved_7d,
        "opened_7d": opened_7d,
        "mttr_7d_s": int(mttr) if mttr is not None else None,
    }
