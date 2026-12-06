"""Batch 8 — launch polish backend: flap-damping + check rollups.

Flap-damping (opt-in, default off): a status group must persist
for N consecutive checks before Activity transitions, overview
buckets and the confirmed_group payload treat it as real. Tests
cover: settings CRUD + validation, confirmed-group derivation,
damped vs undamped transition emission, bucket behavior, and
that incidents are unaffected.

Rollups: raw checks older than 35 days roll into hourly
check_rollups and are purged; uptime_days merges both sources;
recent data is untouched; the job is idempotent.
"""
from datetime import datetime, timedelta

from app import activity, poller
from app.db import SessionLocal
from app.localtime import utcnow_naive
from app.models import ActivityEvent, Check, CheckRollup, Project, User
from tests.conftest import login, mut_headers, register_and_verify

EMAIL = "batch8@example.com"
OTHER = "batch8-other@example.com"
PASSWORD = "batch8-password-123"


def _auth_client(client, email=EMAIL):
    register_and_verify(client, email, PASSWORD)
    login(client, email, PASSWORD)
    return client


def _make_project(client, name="Flappy"):
    r = client.post("/api/v1/projects",
                    json={"name": name, "type": "website",
                          "live_url": "https://flappy.example.com"},
                    headers=mut_headers(client))
    assert r.status_code == 201, r.text
    return r.json()


def _enable_damping(client, confirm=2):
    r = client.put("/api/v1/settings/monitoring",
                   json={"flap_damping_enabled": True,
                         "flap_confirm_checks": confirm},
                   headers=mut_headers(client))
    assert r.status_code == 200, r.text
    return r.json()


def _write(project_id, result, ms=100):
    """Write one check through the real write path."""
    with SessionLocal() as db:
        project = db.get(Project, project_id)
        status = 503 if result == "down" else 200
        return poller.write_check(db, project, {
            "result": result, "status_code": status,
            "response_ms": ms if result != "down" else None,
            "note": None})


def _events(project_id, kind=None):
    with SessionLocal() as db:
        q = db.query(ActivityEvent).filter_by(project_id=project_id)
        if kind:
            q = q.filter_by(kind=kind)
        return q.order_by(ActivityEvent.id).all()


# ------------------------------------------------------------------ #
# Settings                                                            #
# ------------------------------------------------------------------ #

def test_monitoring_settings_default_off(client):
    _auth_client(client)
    r = client.get("/api/v1/settings/monitoring")
    assert r.status_code == 200
    assert r.json() == {"flap_damping_enabled": False,
                        "flap_confirm_checks": 2}


def test_monitoring_settings_roundtrip_and_validation(client):
    _auth_client(client)
    out = _enable_damping(client, confirm=3)
    assert out == {"flap_damping_enabled": True, "flap_confirm_checks": 3}
    r = client.get("/api/v1/settings/monitoring")
    assert r.json()["flap_confirm_checks"] == 3
    for bad in (0, 6, -1):
        r = client.put("/api/v1/settings/monitoring",
                       json={"flap_damping_enabled": True,
                             "flap_confirm_checks": bad},
                       headers=mut_headers(client))
        assert r.status_code == 422, (bad, r.text)


def test_monitoring_settings_require_auth(client):
    assert client.get("/api/v1/settings/monitoring").status_code == 401
    r = client.put("/api/v1/settings/monitoring",
                   json={"flap_damping_enabled": True,
                         "flap_confirm_checks": 2},
                   headers=mut_headers(client))
    assert r.status_code == 401


def test_monitoring_settings_owner_isolated(client):
    _auth_client(client)
    _enable_damping(client, confirm=4)
    _auth_client(client, email=OTHER)
    r = client.get("/api/v1/settings/monitoring")
    assert r.json() == {"flap_damping_enabled": False,
                        "flap_confirm_checks": 2}


# ------------------------------------------------------------------ #
# Confirmed-group derivation                                          #
# ------------------------------------------------------------------ #

def _seed_results(project_id, results):
    """Insert checks directly (bypasses emission) oldest first."""
    base = utcnow_naive() - timedelta(hours=len(results))
    with SessionLocal() as db:
        for i, result in enumerate(results):
            db.add(Check(project_id=project_id, result=result,
                         status_code=200 if result != "down" else 503,
                         response_ms=100,
                         checked_at=base + timedelta(minutes=i)))
        db.commit()


def test_confirmed_group_needs_a_run(client):
    _auth_client(client)
    p = _make_project(client)
    _seed_results(p["id"], ["up", "up", "slow", "up", "slow", "up"])
    with SessionLocal() as db:
        # No slow run reaches 2; the newest long-enough run is the
        # opening up/up — confirmed stays ok through the flapping.
        assert activity.confirmed_group(db, p["id"], 2) == "ok"
        assert activity.confirmed_group(db, p["id"], 1) == "ok"


def test_confirmed_group_flips_after_n_consecutive(client):
    _auth_client(client)
    p = _make_project(client)
    _seed_results(p["id"], ["up", "up", "slow", "slow", "up"])
    with SessionLocal() as db:
        assert activity.confirmed_group(db, p["id"], 2) == "slow"
        assert activity.confirmed_group(db, p["id"], 1) == "ok"


def test_confirmed_group_none_when_no_run_long_enough(client):
    _auth_client(client)
    p = _make_project(client)
    _seed_results(p["id"], ["up", "slow"])
    with SessionLocal() as db:
        assert activity.confirmed_group(db, p["id"], 2) is None
        assert activity.confirmed_group(db, p["id"], 5) is None


def test_confirmed_group_cold_start_counts_as_ok(client):
    _auth_client(client)
    p = _make_project(client)
    _seed_results(p["id"], ["cold-start", "up", "slow", "slow"])
    with SessionLocal() as db:
        assert activity.confirmed_group(db, p["id"], 2) == "slow"
    _seed_results(p["id"], ["cold-start"])
    with SessionLocal() as db:
        # newest run cold-start(1) then slow(2): still slow.
        assert activity.confirmed_group(db, p["id"], 2) == "slow"


# ------------------------------------------------------------------ #
# Damped vs undamped emission                                         #
# ------------------------------------------------------------------ #

def test_undamped_flapping_emits_every_flip(client):
    _auth_client(client)
    p = _make_project(client)
    for result in ("up", "slow", "up", "slow", "up"):
        _write(p["id"], result, ms=2500 if result == "slow" else 100)
    kinds = [e.kind for e in _events(p["id"])]
    assert kinds == ["status_slow", "status_recovered",
                     "status_slow", "status_recovered"]


def test_damped_flapping_emits_nothing_until_confirmed(client):
    _auth_client(client)
    _enable_damping(client, confirm=2)
    p = _make_project(client)
    for result in ("up", "up", "slow", "up", "slow", "up"):
        _write(p["id"], result, ms=2500 if result == "slow" else 100)
    assert _events(p["id"]) == []
    # Two consecutive slow checks confirm the flip — one event.
    _write(p["id"], "slow", ms=2600)
    _write(p["id"], "slow", ms=2700)
    kinds = [e.kind for e in _events(p["id"])]
    assert kinds == ["status_slow"]
    # One ok check does not confirm recovery; the second does.
    _write(p["id"], "up", ms=120)
    assert [e.kind for e in _events(p["id"])] == ["status_slow"]
    _write(p["id"], "up", ms=110)
    assert [e.kind for e in _events(p["id"])] == [
        "status_slow", "status_recovered"]


def test_damped_down_transition_and_incident_still_fire(client):
    _auth_client(client)
    _enable_damping(client, confirm=3)
    p = _make_project(client)
    _write(p["id"], "up")
    _write(p["id"], "up")
    _write(p["id"], "up")
    _write(p["id"], "down")
    _write(p["id"], "down")
    # Incident engine is run-based already: 2 downs open it even
    # though damping (3) has not confirmed "down" for Activity.
    kinds = [e.kind for e in _events(p["id"])]
    assert "incident_opened" in kinds
    assert "status_down" not in kinds
    _write(p["id"], "down")
    kinds = [e.kind for e in _events(p["id"])]
    assert "status_down" in kinds


def test_damping_off_bucket_uses_latest_check(client):
    _auth_client(client)
    p = _make_project(client)
    _write(p["id"], "up")
    _write(p["id"], "slow", ms=2500)
    r = client.get("/api/v1/projects/overview")
    assert r.status_code == 200
    item = next(i for i in r.json()["projects"]
                if i["project"]["id"] == p["id"])
    assert item["confirmed_group"] is None
    assert r.json()["summary"]["warning"] == 1


def test_damping_on_bucket_uses_confirmed_group(client):
    _auth_client(client)
    _enable_damping(client, confirm=2)
    p = _make_project(client)
    _write(p["id"], "up")
    _write(p["id"], "up")
    _write(p["id"], "slow", ms=2500)  # single slow: not confirmed
    r = client.get("/api/v1/projects/overview")
    item = next(i for i in r.json()["projects"]
                if i["project"]["id"] == p["id"])
    assert item["confirmed_group"] == "ok"
    assert r.json()["summary"]["live"] == 1
    assert r.json()["summary"]["warning"] == 0
    # Confirm slow; bucket flips.
    _write(p["id"], "slow", ms=2600)
    r = client.get("/api/v1/projects/overview")
    item = next(i for i in r.json()["projects"]
                if i["project"]["id"] == p["id"])
    assert item["confirmed_group"] == "slow"
    assert r.json()["summary"]["warning"] == 1
    # project_status agrees.
    r = client.get(f"/api/v1/projects/{p['id']}/status")
    assert r.json()["confirmed_group"] == "slow"


def test_damping_unconfirmed_new_project_falls_back_to_latest(client):
    _auth_client(client)
    _enable_damping(client, confirm=3)
    p = _make_project(client)
    _write(p["id"], "slow", ms=2500)  # no run of 3 yet
    r = client.get("/api/v1/projects/overview")
    item = next(i for i in r.json()["projects"]
                if i["project"]["id"] == p["id"])
    assert item["confirmed_group"] is None
    # Honest fallback: not enough data to damp, latest speaks.
    assert r.json()["summary"]["warning"] == 1


# ------------------------------------------------------------------ #
# Rollups                                                             #
# ------------------------------------------------------------------ #

def _seed_old_checks(project_id, when, results, ms=100):
    with SessionLocal() as db:
        for i, result in enumerate(results):
            db.add(Check(project_id=project_id, result=result,
                         status_code=200 if result != "down" else 503,
                         response_ms=ms if result != "down" else None,
                         checked_at=when + timedelta(minutes=i)))
        db.commit()


def test_rollup_purges_old_and_preserves_uptime_days(client):
    _auth_client(client)
    p = _make_project(client)
    now = utcnow_naive()
    old_day = (now - timedelta(days=40)).replace(
        hour=10, minute=0, second=0, microsecond=0)
    _seed_old_checks(p["id"], old_day, ["up", "up", "slow", "down"], ms=120)
    _seed_old_checks(p["id"], old_day + timedelta(hours=1), ["up", "up"],
                     ms=80)
    recent = now - timedelta(hours=2)
    _seed_old_checks(p["id"], recent, ["up"], ms=90)

    with SessionLocal() as db:
        before = poller.uptime_days(db, p["id"], 90)
        out = poller.rollup_old_checks(db, now=now)
        after = poller.uptime_days(db, p["id"], 90)
        assert out["purged"] == 6
        assert out["hours"] == 2
        # 90-day strip identical before/after.
        assert before == after
        # Raw old rows gone; recent row untouched.
        remaining = db.query(Check).filter_by(project_id=p["id"]).all()
        assert len(remaining) == 1
        rollups = (db.query(CheckRollup).filter_by(project_id=p["id"])
                   .order_by(CheckRollup.hour_start).all())
        assert len(rollups) == 2
        assert (rollups[0].up_count, rollups[0].slow_count,
                rollups[0].down_count) == (2, 1, 1)
        assert rollups[0].ms_sum == 120 * 3  # down row has no ms
        assert rollups[0].ms_count == 3
        assert rollups[1].up_count == 2


def test_rollup_is_idempotent_and_respects_boundary(client):
    _auth_client(client)
    p = _make_project(client)
    now = utcnow_naive()
    inside = now - timedelta(days=34)  # younger than retention
    _seed_old_checks(p["id"], inside, ["up", "down"])
    with SessionLocal() as db:
        out = poller.rollup_old_checks(db, now=now)
        assert out == {"hours": 0, "purged": 0}
        assert db.query(Check).filter_by(project_id=p["id"]).count() == 2
    old = now - timedelta(days=36)
    _seed_old_checks(p["id"], old, ["up"])
    with SessionLocal() as db:
        out1 = poller.rollup_old_checks(db, now=now)
        out2 = poller.rollup_old_checks(db, now=now)
        assert out1["purged"] == 1
        assert out2 == {"hours": 0, "purged": 0}
        assert db.query(CheckRollup).filter_by(
            project_id=p["id"]).count() == 1


def test_rollup_merges_with_raw_on_boundary_day(client):
    _auth_client(client)
    p = _make_project(client)
    now = utcnow_naive()
    # Same calendar day: one hour rolled (36 d ago, hour-aligned
    # cutoff keeps later hours raw only if younger than 35 d —
    # use two days instead: day A fully rolled, day B raw).
    day_a = (now - timedelta(days=38)).replace(
        hour=9, minute=0, second=0, microsecond=0)
    _seed_old_checks(p["id"], day_a, ["down", "down"])
    _seed_old_checks(p["id"], now - timedelta(hours=3), ["up"])
    with SessionLocal() as db:
        poller.rollup_old_checks(db, now=now)
        days = poller.uptime_days(db, p["id"], 90)
        by_date = {d["date"]: d for d in days}
        a = by_date[day_a.date().isoformat()]
        assert a["status"] == "down" and a["checks"] == 2
        today = by_date[now.date().isoformat()]
        assert today["status"] == "up" and today["checks"] == 1


def test_alembic_head_is_0009(client):
    r = client.get("/api/v1/health")
    assert r.json()["alembic"] == "0009"
