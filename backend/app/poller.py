"""DevAtlas status engine — Batch 2.

The poller lives inside the FastAPI backend (plan §7: no separate
worker service in v1). A background loop ticks every POLLER_TICK_S
seconds, finds projects whose last check is older than their
check_interval_minutes, and probes them concurrently.

Cold-start rule (plan §4.1 — the edge over UptimeRobot): a Render
free backend sleeps after ~15 min idle, so a slow first response is
"waking up", NOT down. First attempt timeout 15 s; on timeout ONE
retry with a 60 s timeout. Retry success = result "cold-start" with
a note "Cold start - woke in Xs". Retry failure = "down".
Connection refused / DNS failure = "down" immediately: nothing is
listening, so a retry cannot wake it (a sleeping Render service
still accepts the connection — the proxy holds it while the
service wakes — so a refused connection is genuinely down).

Classification of a response that arrives:
- status < 500 -> the server is alive: "up", or "slow" when
  response_ms > SLOW_MS (a 404 on "/" counts as alive — e.g.
  SaveClip's backend answers 404 with no health endpoint).
- status >= 500 -> "down" (the app is answering, but erroring).

Projects with no URL are skipped silently (no rows written); the
3 Unverified projects stay Unverified. A passing check on a
project with verified=false flips it to verified — the plan's
Add-Project test-check behaviour (§5.3). A failing check NEVER
un-verifies: verified means "the URL is real", not "up right now".

The HTTP part is async (httpx); the DB writes are synchronous
SQLAlchemy calls made right after each probe. At v1 scale
(~10 projects, one cycle per 30 s) the brief block is fine, and it
keeps the module testable without an async ORM.
"""
import asyncio
import time

import httpx

from . import activity, incidents
from .db import SessionLocal
from .localtime import utcnow_naive
from .models import Check, Project

# First attempt: a Render cold start takes 38-50 s to wake, so 15 s
# is deliberately too short for a sleeping backend — the timeout IS
# the cold-start detector. Retry gets 60 s, enough for the wake.
FIRST_TIMEOUT_S = 15.0
RETRY_TIMEOUT_S = 60.0
# A response slower than this is "slow", not "up". Round 5: was
# 5000 ms, so DOVIRA answering in ~4.1 s still read as "up" while
# the dashboard's Slow tile read 0 — the threshold was invisible
# and wrong for a monitoring tool. 2 s now, and the Overview shows
# the threshold ("Slow > 2 s") next to the chart.
SLOW_MS = 2000
# Background loop tick. Due-ness is per-project (interval), so the
# tick only needs to be shorter than the shortest interval (2 min).
TICK_S = 30
# Max concurrent probes per cycle.
CONCURRENCY = 5
# Uptime windows offered by the API (hours).
UPTIME_WINDOWS = (24, 168, 720)

RESULTS_UP = ("up", "slow", "cold-start")


def check_url_for(project: Project) -> str | None:
    """The URL the poller probes: health endpoint first, else the
    live URL. None when the project has no URL at all — or when it
    runs local-only (round 5): a local project is never polled, so
    its check URL is None everywhere downstream too."""
    if project.local_only:
        return None
    return project.health_url or project.live_url


def classify(status_code: int, response_ms: int) -> str:
    if status_code >= 500:
        return "down"
    return "slow" if response_ms > SLOW_MS else "up"


def make_client(transport=None) -> httpx.AsyncClient:
    """One shared client shape for the poller and the manual
    check-now endpoint. Tests monkeypatch this to inject a
    MockTransport."""
    return httpx.AsyncClient(
        transport=transport,
        follow_redirects=True,
        headers={"User-Agent": "DevAtlas/1.0 (status-checker)"},
    )


async def probe_url(url: str, client: httpx.AsyncClient) -> dict:
    """Probes one URL. Returns {result, status_code, response_ms,
    note}. Never raises for transport failures — they become
    "down" results (a checker that crashes the loop is useless)."""
    started = time.monotonic()
    try:
        resp = await client.get(
            url, timeout=httpx.Timeout(FIRST_TIMEOUT_S, connect=5.0))
        ms = int((time.monotonic() - started) * 1000)
        return {"result": classify(resp.status_code, ms),
                "status_code": resp.status_code,
                "response_ms": ms, "note": None}
    except httpx.TimeoutException:
        # Possibly a sleeping backend: one wake-up retry, longer.
        try:
            resp = await client.get(
                url, timeout=httpx.Timeout(RETRY_TIMEOUT_S, connect=5.0))
            total = time.monotonic() - started
            ms = int(total * 1000)
            return {"result": "cold-start",
                    "status_code": resp.status_code,
                    "response_ms": ms,
                    "note": f"Cold start - woke in {total:.1f}s"}
        except httpx.TimeoutException:
            return {"result": "down", "status_code": None,
                    "response_ms": None,
                    "note": "Timeout on first try and on wake-up retry"}
        except httpx.HTTPError as exc:
            return {"result": "down", "status_code": None,
                    "response_ms": None,
                    "note": f"Retry failed: {type(exc).__name__}"}
    except httpx.HTTPError as exc:
        # Connection refused / DNS / TLS: nothing listening.
        return {"result": "down", "status_code": None,
                "response_ms": None,
                "note": f"{type(exc).__name__}: {str(exc)[:150]}"}


def write_check(db, project: Project, outcome: dict,
                source: str = "poller") -> Check:
    """Persists one probe outcome. A passing outcome on an
    unverified project marks it verified (see module docstring).
    `source` is "poller" (this module's HTTP probe) or "agent"
    (Batch 7 local-agent report) — same rules either way, only
    the verified note's wording differs."""
    now = utcnow_naive()
    row = Check(
        project_id=project.id,
        status_code=outcome["status_code"],
        response_ms=outcome["response_ms"],
        result=outcome["result"],
        note=(outcome["note"] or "")[:500] or None,
        checked_at=now,
    )
    prev = latest_check(db, project.id)
    db.add(row)
    db.flush()  # the incident rules query the check stream incl. this row
    incidents.evaluate(db, project, row)
    # Batch 8: flap-damping is opt-in per owner. Off (default)
    # keeps the exact pre-Batch-8 transition rule; on, Activity
    # only hears about confirmed group changes.
    from .models import User

    owner = db.get(User, project.user_id)
    if owner is not None and owner.flap_damping_enabled:
        activity.emit_status_transition_damped(
            db, project, row, owner.flap_confirm_checks)
    else:
        activity.emit_status_transition(
            db, project, prev.result if prev else None, row)
    if outcome["result"] in RESULTS_UP and not project.verified:
        project.verified = True
        who = "local agent" if source == "agent" else "poller"
        project.verified_note = (
            f"Confirmed live by {who} (HTTP {outcome['status_code']}, "
            f"{outcome['response_ms']} ms) - {now.date().isoformat()}")
    db.commit()
    db.refresh(row)
    return row


async def check_project(db, project: Project,
                        client: httpx.AsyncClient) -> Check | None:
    """Probes one project and records the result. Returns None when
    the project has no URL — or is local-only (round 5): nothing to
    probe, nothing recorded, so a stopped local process never
    becomes a failed check."""
    if project.local_only:
        return None
    url = check_url_for(project)
    if url is None:
        return None
    outcome = await probe_url(url, client)
    return write_check(db, project, outcome)


def due_projects(db, now=None) -> list:
    """Non-archived, non-local-only projects with a URL whose last
    check is older than their interval — or never checked. Ordered
    by id (stable). Local-only projects are never due (round 5)."""
    from sqlalchemy import func

    now = now or utcnow_naive()
    last = (db.query(Check.project_id,
                     func.max(Check.checked_at).label("last"))
            .group_by(Check.project_id).subquery())
    rows = (db.query(Project, last.c.last)
            .outerjoin(last, last.c.project_id == Project.id)
            .filter(Project.archived.is_(False))
            .filter(Project.local_only.is_(False))
            .filter((Project.health_url.isnot(None))
                    | (Project.live_url.isnot(None)))
            .order_by(Project.id)
            .all())
    due = []
    for project, last_checked in rows:
        if last_checked is None:
            due.append(project)
            continue
        from datetime import timedelta
        if now - last_checked >= timedelta(
                minutes=project.check_interval_minutes):
            due.append(project)
    return due


async def run_poll_cycle(db_factory=SessionLocal,
                         transport=None) -> list:
    """One poll cycle: probe every due project concurrently and
    record the results. Returns the Check rows written. A failure
    on one project never stops the others."""
    from . import audit

    results = []
    with db_factory() as db:
        projects = due_projects(db)
        if not projects:
            return results
        sem = asyncio.Semaphore(CONCURRENCY)

        async def _one(project):
            async with sem:
                async with make_client(transport) as client:
                    try:
                        with db_factory() as pdb:
                            fresh = pdb.get(Project, project.id)
                            if fresh is None or fresh.archived:
                                return None
                            return await check_project(pdb, fresh, client)
                    except Exception as exc:  # noqa: BLE001
                        audit.log("poller.project_failed",
                                  detail=f"{project.id}:{str(exc)[:150]}")
                        return None

        results = [r for r in await asyncio.gather(
            *(_one(p) for p in projects)) if r is not None]
    return results


def latest_check(db, project_id: int) -> Check | None:
    return (db.query(Check)
            .filter_by(project_id=project_id)
            .order_by(Check.checked_at.desc(), Check.id.desc())
            .first())


def consecutive_failures(db, project_id: int, limit: int = 50) -> int:
    """Trailing run of "down" results (Batch 4 opens an incident
    after 2)."""
    rows = (db.query(Check.result)
            .filter_by(project_id=project_id)
            .order_by(Check.checked_at.desc(), Check.id.desc())
            .limit(limit).all())
    n = 0
    for (result,) in rows:
        if result == "down":
            n += 1
        else:
            break
    return n


def uptime(db, project_id: int, hours: int) -> dict:
    """Uptime over the last `hours` from real check rows. "Up" is
    up + slow + cold-start (the service answered); "down" is down;
    not_checked rows are excluded. An empty window returns
    uptime_pct None — an honest empty state, never a fake 100."""
    from datetime import timedelta

    from sqlalchemy import func

    since = utcnow_naive() - timedelta(hours=hours)
    counts = dict(
        db.query(Check.result, func.count())
        .filter(Check.project_id == project_id,
                Check.checked_at >= since)
        .group_by(Check.result).all())
    up_n = sum(counts.get(r, 0) for r in RESULTS_UP)
    down_n = counts.get("down", 0)
    total = up_n + down_n
    return {
        "project_id": project_id,
        "hours": hours,
        "checks": total,
        "up": up_n,
        "down": down_n,
        "uptime_pct": (round(100.0 * up_n / total, 2)
                       if total else None),
    }


def uptime_days(db, project_id: int, days: int) -> list:
    """Per-day uptime for the last `days` calendar days (UTC), oldest
    first — the status-page strip (redesign round 4). Always `days`
    rows: a day with no checks is status "none", an honest gap, never
    rendered as green. "Up" is up + slow + cold-start (the service
    answered); "down" is failed checks. A day is "up" when every check
    answered, "down" when every check failed, "partial" in between;
    not_checked rows are excluded, as in uptime()."""
    from datetime import date, datetime, time, timedelta

    from sqlalchemy import func

    today = utcnow_naive().date()
    start = today - timedelta(days=days - 1)
    rows = (db.query(func.date(Check.checked_at).label("day"),
                     Check.result, func.count())
            .filter(Check.project_id == project_id,
                    Check.checked_at >= datetime.combine(start, time.min))
            .group_by("day", Check.result).all())
    per_day: dict = {}
    for day, result, count in rows:
        if isinstance(day, str):
            day = date.fromisoformat(day)
        per_day.setdefault(day, {})[result] = count
    # Batch 8: days older than the raw retention window live in
    # hourly rollups. Rolled hours and surviving raw rows are
    # disjoint (rollup deletes its raw rows), so counts simply add.
    from .models import CheckRollup

    rollups = (db.query(CheckRollup)
               .filter(CheckRollup.project_id == project_id,
                       CheckRollup.hour_start
                       >= datetime.combine(start, time.min))
               .all())
    for r in rollups:
        counts = per_day.setdefault(r.hour_start.date(), {})
        counts["up"] = counts.get("up", 0) + r.up_count
        counts["slow"] = counts.get("slow", 0) + r.slow_count
        counts["cold-start"] = counts.get("cold-start", 0) + r.cold_count
        counts["down"] = counts.get("down", 0) + r.down_count
    out = []
    for i in range(days):
        d = start + timedelta(days=i)
        counts = per_day.get(d, {})
        up_n = sum(counts.get(r, 0) for r in RESULTS_UP)
        down_n = counts.get("down", 0)
        total = up_n + down_n
        if total == 0:
            status = "none"
        elif down_n == 0:
            status = "up"
        elif up_n == 0:
            status = "down"
        else:
            status = "partial"
        out.append({
            "date": d.isoformat(),
            "up": up_n,
            "down": down_n,
            "checks": total,
            "status": status,
        })
    return out


# ---------- retention rollup (Batch 8) -----------------------------------
# Raw checks are kept 35 days — beyond every raw reader (uptime
# max 720 h = 30 d, series max 30 d). Older complete hours roll
# into check_rollups so 90-day uptime strips keep their history
# while the checks table stays bounded.
RETENTION_DAYS = 35


def rollup_old_checks(db, now=None) -> dict:
    """Roll every complete hour older than RETENTION_DAYS into
    check_rollups and delete its raw rows. Idempotent: an hour
    that already has a rollup just loses its raw rows. Returns
    {"hours": n, "purged": m}."""
    from datetime import timedelta

    from .models import CheckRollup

    now = now or utcnow_naive()
    cutoff = (now - timedelta(days=RETENTION_DAYS)).replace(
        minute=0, second=0, microsecond=0)
    rows = (db.query(Check.project_id, Check.checked_at, Check.result,
                     Check.response_ms)
            .filter(Check.checked_at < cutoff)
            .all())
    if not rows:
        return {"hours": 0, "purged": 0}
    agg: dict = {}
    for pid, checked_at, result, ms in rows:
        hour = checked_at.replace(minute=0, second=0, microsecond=0)
        a = agg.setdefault((pid, hour), {
            "up_count": 0, "slow_count": 0, "cold_count": 0,
            "down_count": 0, "ms_sum": 0, "ms_count": 0})
        if result == "up":
            a["up_count"] += 1
        elif result == "slow":
            a["slow_count"] += 1
        elif result == "cold-start":
            a["cold_count"] += 1
        elif result == "down":
            a["down_count"] += 1
        if ms is not None:
            a["ms_sum"] += ms
            a["ms_count"] += 1
    existing = {(r.project_id, r.hour_start) for r in
                db.query(CheckRollup.project_id, CheckRollup.hour_start)
                .filter(CheckRollup.hour_start < cutoff).all()}
    for (pid, hour), a in agg.items():
        if (pid, hour) not in existing:
            db.add(CheckRollup(project_id=pid, hour_start=hour, **a))
    purged = (db.query(Check)
              .filter(Check.checked_at < cutoff)
              .delete(synchronize_session=False))
    db.commit()
    return {"hours": len(agg), "purged": purged}


# ---------- background loop (started from the app lifespan) ---------------
_poller_task: asyncio.Task | None = None
_last_rollup_at = None


async def _poller_loop() -> None:
    from datetime import timedelta

    from . import audit

    global _last_rollup_at
    while True:
        try:
            await run_poll_cycle()
        except Exception as exc:  # noqa: BLE001 — the loop must not die
            audit.log("poller.cycle_failed", detail=str(exc)[:200])
        # Retention rollup at most hourly; a restart just re-scans
        # once (idempotent), never double-counts.
        now = utcnow_naive()
        if (_last_rollup_at is None
                or now - _last_rollup_at >= timedelta(hours=1)):
            _last_rollup_at = now
            try:
                with SessionLocal() as db:
                    out = rollup_old_checks(db, now=now)
                if out["purged"]:
                    audit.log(
                        "poller.rollup",
                        detail=f"hours={out['hours']} purged={out['purged']}")
            except Exception as exc:  # noqa: BLE001
                audit.log("poller.rollup_failed", detail=str(exc)[:200])
        await asyncio.sleep(TICK_S)


def start_poller() -> None:
    global _poller_task
    if _poller_task is None or _poller_task.done():
        _poller_task = asyncio.create_task(_poller_loop())


def stop_poller() -> None:
    global _poller_task
    if _poller_task is not None and not _poller_task.done():
        _poller_task.cancel()
    _poller_task = None
