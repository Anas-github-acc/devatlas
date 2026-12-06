"""DevAtlas activity timeline — Batch 6.

One merged "what changed" stream across a user's projects. Events
are written at the moment the change is observed — incident
lifecycle (app.incidents), deploy sync and commit sync
(app.integrations), and per-check status transitions
(app.poller.write_check) — into the activity_events table, so the
read path is a single indexed, cursor-paginated query instead of a
four-way merge on every request.

Migration 0007 backfills history from incidents, deploys and check
transitions. Commit events start with the first Batch 6 sync: only
the last commit was stored before, so older pushes cannot be
reconstructed honestly — the migration seeds last_seen_sha from the
stored snapshot and emits nothing for the past.

Kinds (filter groups in KIND_GROUPS):
- incident_opened / incident_escalated / incident_resolved
- deploy_live / deploy_failed
- commit
- status_down / status_slow / status_recovered

Status events are single-check transitions (a blip shows here);
incidents are the sustained version of the same signal. Both are
real; the UI filters keep them apart.
"""
import base64
import json
from datetime import datetime, timezone

from sqlalchemy import and_, or_
from sqlalchemy.orm import Session

from .localtime import utcnow_naive
from .models import ActivityEvent, Project

KIND_GROUPS = {
    "incidents": ("incident_opened", "incident_escalated",
                  "incident_resolved"),
    "deploys": ("deploy_live", "deploy_failed"),
    "commits": ("commit",),
    "status": ("status_down", "status_slow", "status_recovered"),
}

FILTERS = ("all", *KIND_GROUPS.keys())


def emit(db: Session, project: Project, kind: str, title: str,
         detail: str | None = None, ref_id: int | None = None,
         occurred_at: datetime | None = None) -> ActivityEvent:
    """Append one event. Caller commits (same transaction as the
    change that caused it, so an event can never describe a change
    that rolled back)."""
    if occurred_at is not None and occurred_at.tzinfo is not None:
        # Storage convention is naive UTC (utcnow_naive); provider
        # timestamps arrive tz-aware and must not shift the timeline.
        occurred_at = occurred_at.astimezone(timezone.utc).replace(
            tzinfo=None)
    ev = ActivityEvent(
        user_id=project.user_id,
        project_id=project.id,
        kind=kind,
        title=title[:300],
        detail=detail[:500] if detail else None,
        ref_id=ref_id,
        occurred_at=occurred_at or utcnow_naive(),
    )
    db.add(ev)
    db.flush()
    return ev


# ------------------------------------------------------------------ #
# Status transitions (per-check)                                      #
# ------------------------------------------------------------------ #

def result_group(result: str | None) -> str | None:
    """Collapse check results into transition groups. cold-start
    answered, so it groups with up; not_checked carries no signal."""
    if result in ("up", "cold-start"):
        return "ok"
    if result == "slow":
        return "slow"
    if result == "down":
        return "down"
    return None


def emit_status_transition(db: Session, project: Project,
                           prev_result: str | None, check) -> None:
    """Emit when this check's group differs from the previous
    check's group. The first-ever check only sets the baseline."""
    prev = result_group(prev_result)
    cur = result_group(check.result)
    if prev is None or cur is None or prev == cur:
        return
    _emit_group(db, project, cur, check)


def confirmed_group(db: Session, project_id: int, confirm_checks: int,
                    exclude_check_id: int | None = None) -> str | None:
    """Batch 8 flap-damping: the newest status group that has
    persisted for at least `confirm_checks` consecutive checks.

    Derived from the check stream (no stored state): scan newest
    first, build runs of equal groups, and the first run long
    enough is the confirmed group. A single slow check inside an
    ok stream never confirms "slow", so near-threshold flapping
    (2.0 s vs 2.1 s) stops spamming Activity. not_checked rows
    carry no signal and neither confirm nor break a run. Returns
    None when no run is long enough yet (new project)."""
    from .models import Check

    q = db.query(Check.result).filter_by(project_id=project_id)
    if exclude_check_id is not None:
        q = q.filter(Check.id != exclude_check_id)
    rows = (q.order_by(Check.checked_at.desc(), Check.id.desc())
            .limit(500).all())
    runs: list = []
    for (result,) in rows:
        g = result_group(result)
        if g is None:
            continue
        if runs and runs[-1][0] == g:
            runs[-1][1] += 1
        else:
            runs.append([g, 1])
    for g, count in runs:
        if count >= confirm_checks:
            return g
    return None


def emit_status_transition_damped(db: Session, project: Project, check,
                                  confirm_checks: int) -> None:
    """Flap-damped transition: emit only when the CONFIRMED group
    changes. The first confirmation sets the baseline silently,
    mirroring the undamped first-check rule."""
    before = confirmed_group(db, project.id, confirm_checks,
                             exclude_check_id=check.id)
    after = confirmed_group(db, project.id, confirm_checks)
    if before is None or after is None or before == after:
        return
    _emit_group(db, project, after, check)


def _emit_group(db: Session, project: Project, group: str, check) -> None:
    if group == "down":
        detail = (f"HTTP {check.status_code}" if check.status_code
                  else (check.note or "no response"))
        emit(db, project, "status_down",
             f"{project.name} check failed", detail,
             ref_id=check.id, occurred_at=check.checked_at)
    elif group == "slow":
        detail = (f"{check.response_ms} ms"
                  if check.response_ms is not None else None)
        emit(db, project, "status_slow",
             f"{project.name} responding slowly", detail,
             ref_id=check.id, occurred_at=check.checked_at)
    else:  # ok, coming from slow/down
        detail = (f"{check.response_ms} ms"
                  if check.response_ms is not None else None)
        emit(db, project, "status_recovered",
             f"{project.name} responding again", detail,
             ref_id=check.id, occurred_at=check.checked_at)


# ------------------------------------------------------------------ #
# Incident / deploy / commit emitters (shared titles)                 #
# ------------------------------------------------------------------ #

def emit_incident_opened(db: Session, project: Project, incident) -> None:
    if incident.trigger == "down":
        title = f"{project.name} went down"
    else:
        title = f"{project.name} is slow"
    emit(db, project, "incident_opened", title, incident.summary,
         ref_id=incident.id, occurred_at=incident.started_at)


def emit_incident_escalated(db: Session, project: Project, incident) -> None:
    emit(db, project, "incident_escalated",
         f"{project.name} escalated to down", incident.summary,
         ref_id=incident.id, occurred_at=incident.escalated_at)


def format_duration_s(seconds: int) -> str:
    """73635 -> '20 h 27 m'; 932 -> '15 m 32 s'; 45 -> '45 s'."""
    seconds = max(0, int(seconds))
    if seconds < 60:
        return f"{seconds} s"
    minutes, secs = divmod(seconds, 60)
    if minutes < 60:
        return f"{minutes} m {secs} s" if secs else f"{minutes} m"
    hours, minutes = divmod(minutes, 60)
    if hours < 48:
        return f"{hours} h {minutes} m" if minutes else f"{hours} h"
    days, hours = divmod(hours, 24)
    return f"{days} d {hours} h" if hours else f"{days} d"


def emit_incident_resolved(db: Session, project: Project, incident) -> None:
    if incident.resolution == "manual":
        title = f"{project.name} incident resolved"
    else:
        title = f"{project.name} recovered"
    detail = None
    if incident.duration_s is not None:
        detail = f"Lasted {format_duration_s(incident.duration_s)}"
    emit(db, project, "incident_resolved", title, detail,
         ref_id=incident.id, occurred_at=incident.ended_at)


def emit_deploy(db: Session, project: Project, deploy) -> None:
    """Live/failed deploys only — a building deploy is transient;
    its terminal state emits when a later sync observes it."""
    if deploy.status == "live":
        kind, title = "deploy_live", f"{project.name} deployed"
    elif deploy.status == "failed":
        kind, title = "deploy_failed", f"{project.name} deploy failed"
    else:
        return
    emit(db, project, kind, title, deploy.commit_message,
         ref_id=deploy.id,
         occurred_at=deploy.deployed_at or deploy.created_at)


def emit_commit(db: Session, project: Project, commit: dict,
                occurred_at: datetime | None) -> None:
    sha = commit.get("sha") or ""
    author = commit.get("author")
    detail = " · ".join(part for part in (sha, author) if part) or None
    emit(db, project, "commit",
         f"{project.name}: {commit.get('message') or 'New commit'}",
         detail, occurred_at=occurred_at)


# ------------------------------------------------------------------ #
# Cursor pagination                                                   #
# ------------------------------------------------------------------ #

def encode_cursor(occurred_at: datetime, event_id: int) -> str:
    raw = json.dumps({"t": occurred_at.isoformat(), "i": event_id})
    return base64.urlsafe_b64encode(raw.encode()).decode()


def decode_cursor(raw: str) -> tuple[datetime, int]:
    """Raises ValueError on anything malformed — the endpoint maps
    that to 422, never a silent restart from page one."""
    try:
        data = json.loads(base64.urlsafe_b64decode(raw.encode()))
        occurred_at = datetime.fromisoformat(data["t"])
        event_id = int(data["i"])
    except (ValueError, KeyError, TypeError) as exc:
        raise ValueError("bad cursor") from exc
    if occurred_at.tzinfo is not None:
        occurred_at = occurred_at.replace(tzinfo=None)
    return occurred_at, event_id


def list_events(db: Session, user_id: int, limit: int,
                before: tuple[datetime, int] | None = None,
                group: str = "all") -> tuple[list, str | None]:
    """Newest first. Returns (rows, next_cursor); rows are
    (ActivityEvent, Project) pairs. Ordering is
    (occurred_at, id) descending — id breaks same-timestamp ties
    deterministically, which is what makes the cursor exact."""
    q = (db.query(ActivityEvent, Project)
         .join(Project, Project.id == ActivityEvent.project_id)
         .filter(ActivityEvent.user_id == user_id))
    if group != "all":
        q = q.filter(ActivityEvent.kind.in_(KIND_GROUPS[group]))
    if before is not None:
        t, i = before
        q = q.filter(or_(
            ActivityEvent.occurred_at < t,
            and_(ActivityEvent.occurred_at == t, ActivityEvent.id < i),
        ))
    rows = (q.order_by(ActivityEvent.occurred_at.desc(),
                       ActivityEvent.id.desc())
            .limit(limit + 1).all())
    next_cursor = None
    if len(rows) > limit:
        rows = rows[:limit]
        last = rows[-1][0]
        next_cursor = encode_cursor(last.occurred_at, last.id)
    return rows, next_cursor
