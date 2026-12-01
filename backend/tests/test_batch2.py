"""Batch 2 tests: status engine (poller, cold-start retry, uptime).

All HTTP is faked with httpx.MockTransport — no real network. Timeouts
are monkeypatched small so the cold-start/slow paths run in
milliseconds instead of 15 s. The Batch 1 `client` fixture wipes all
rows per test, and POLLER_ENABLED=0 (conftest) keeps the background
loop out of TestClient.
"""
import asyncio
from datetime import timedelta

import httpx
import pytest

from app import poller
from app.db import SessionLocal
from app.localtime import utcnow_naive
from app.models import Check, Project, User

from conftest import (
    login,
    mut_headers,
    register_and_verify,
)

EMAIL = "batch2@example.com"


def _transport(handler):
    return httpx.MockTransport(handler)


def _make_project(db, user_id, name="P", url="https://example.com",
                  interval=5, verified=False, archived=False):
    row = Project(user_id=user_id, name=name, slug=name.lower(),
                  type="website", live_url=url, health_url=url,
                  check_interval_minutes=interval, verified=verified,
                  archived=archived)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _make_user(db, email=EMAIL):
    row = User(email=email, password_hash="x", email_verified=True)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _run(coro):
    return asyncio.run(coro)


def _client_for(handler):
    return httpx.AsyncClient(transport=_transport(handler),
                             follow_redirects=True)


# ---------- probe_url classification --------------------------------------
def test_probe_fast_200_is_up(db, monkeypatch):
    proj = _make_project(db, _make_user(db).id)

    async def handler(request):
        return httpx.Response(200)

    row = _run(poller.check_project(db, proj, _client_for(handler)))
    assert row is not None and row.result == "up"
    assert row.status_code == 200 and row.response_ms is not None
    assert row.response_ms < 5000


def test_probe_404_is_up_alive(db):
    proj = _make_project(db, _make_user(db).id)

    async def handler(request):
        return httpx.Response(404)

    row = _run(poller.check_project(db, proj, _client_for(handler)))
    assert row.result == "up" and row.status_code == 404


def test_probe_500_is_down(db):
    proj = _make_project(db, _make_user(db).id)

    async def handler(request):
        return httpx.Response(500)

    row = _run(poller.check_project(db, proj, _client_for(handler)))
    assert row.result == "down" and row.status_code == 500


def test_probe_slow_200_is_slow(db, monkeypatch):
    monkeypatch.setattr(poller, "SLOW_MS", 100)
    proj = _make_project(db, _make_user(db).id)

    async def handler(request):
        await asyncio.sleep(0.2)
        return httpx.Response(200)

    row = _run(poller.check_project(db, proj, _client_for(handler)))
    assert row.result == "slow" and row.response_ms >= 100


def test_probe_timeout_then_200_is_cold_start(db, monkeypatch):
    monkeypatch.setattr(poller, "FIRST_TIMEOUT_S", 0.05)
    monkeypatch.setattr(poller, "RETRY_TIMEOUT_S", 5.0)
    proj = _make_project(db, _make_user(db).id)
    calls = {"n": 0}

    async def handler(request):
        # MockTransport never enforces client timeouts, so a slow
        # handler would just return 200. Raise what the real
        # transport raises on a 0.05 s first timeout instead.
        calls["n"] += 1
        if calls["n"] == 1:
            raise httpx.TimeoutException("timed out", request=request)
        return httpx.Response(200)

    row = _run(poller.check_project(db, proj, _client_for(handler)))
    assert calls["n"] == 2
    assert row.result == "cold-start"
    assert row.note is not None and "woke in" in row.note


def test_probe_timeout_twice_is_down(db, monkeypatch):
    monkeypatch.setattr(poller, "FIRST_TIMEOUT_S", 0.05)
    monkeypatch.setattr(poller, "RETRY_TIMEOUT_S", 0.05)
    proj = _make_project(db, _make_user(db).id)

    async def handler(request):
        # See the cold-start test: raise the timeout directly.
        raise httpx.TimeoutException("timed out", request=request)

    row = _run(poller.check_project(db, proj, _client_for(handler)))
    assert row.result == "down" and row.status_code is None
    assert row.note is not None and "Timeout" in row.note


def test_probe_connect_error_is_down_without_retry(db):
    proj = _make_project(db, _make_user(db).id)
    calls = {"n": 0}

    async def handler(request):
        calls["n"] += 1
        raise httpx.ConnectError("Connection refused", request=request)

    row = _run(poller.check_project(db, proj, _client_for(handler)))
    assert calls["n"] == 1  # no retry: nothing is listening
    assert row.result == "down"


def test_check_project_without_url_writes_nothing(db):
    user = _make_user(db)
    proj = _make_project(db, user.id, url=None)
    proj.health_url = None
    proj.live_url = None
    db.commit()

    async def handler(request):
        return httpx.Response(200)

    assert _run(poller.check_project(db, proj, _client_for(handler))) is None
    assert db.query(Check).count() == 0


def test_passing_check_verifies_unverified_project(db):
    user = _make_user(db)
    proj = _make_project(db, user.id, verified=False)

    async def handler(request):
        return httpx.Response(200)

    _run(poller.check_project(db, proj, _client_for(handler)))
    db.refresh(proj)
    assert proj.verified is True
    assert proj.verified_note is not None and "Confirmed live" in proj.verified_note


def test_failing_check_never_unverifies(db):
    user = _make_user(db)
    proj = _make_project(db, user.id, verified=True)

    async def handler(request):
        return httpx.Response(500)

    _run(poller.check_project(db, proj, _client_for(handler)))
    db.refresh(proj)
    assert proj.verified is True


# ---------- due logic + poll cycle -----------------------------------------
def test_due_projects(db):
    user = _make_user(db)
    now = utcnow_naive()
    # Never checked -> due.
    never = _make_project(db, user.id, name="never", interval=5)
    # Checked 1 min ago, interval 5 -> not due.
    fresh = _make_project(db, user.id, name="fresh", interval=5)
    db.add(Check(project_id=fresh.id, result="up", response_ms=100,
                 checked_at=now - timedelta(minutes=1)))
    # Checked 10 min ago, interval 5 -> due.
    stale = _make_project(db, user.id, name="stale", interval=5)
    db.add(Check(project_id=stale.id, result="up", response_ms=100,
                 checked_at=now - timedelta(minutes=10)))
    # No URL -> never due, even with no checks.
    _make_project(db, user.id, name="nourl", url=None)
    # Archived -> never due.
    _make_project(db, user.id, name="arch", interval=5, archived=True)
    db.commit()
    due = poller.due_projects(db, now)
    assert {p.id for p in due} == {never.id, stale.id}


def test_run_poll_cycle_writes_rows(db):
    user = _make_user(db)
    _make_project(db, user.id, name="a")
    _make_project(db, user.id, name="b")

    async def handler(request):
        return httpx.Response(200)

    rows = _run(poller.run_poll_cycle(
        db_factory=SessionLocal, transport=_transport(handler)))
    assert len(rows) == 2
    assert all(r.result == "up" for r in rows)
    assert db.query(Check).count() == 2


# ---------- uptime + consecutive failures ----------------------------------
def _seed_checks(db, project_id, results, minutes_ago=10):
    # results[0] is the OLDEST check (chronological order), so a list
    # ending in "down", "down" really is two trailing failures.
    now = utcnow_naive()
    n = len(results)
    for i, result in enumerate(results):
        db.add(Check(project_id=project_id, result=result,
                     response_ms=100,
                     checked_at=now - timedelta(
                         minutes=minutes_ago + (n - 1 - i))))
    db.commit()


def test_uptime_counts_up_slow_coldstart_as_up(db):
    user = _make_user(db)
    proj = _make_project(db, user.id)
    _seed_checks(db, proj.id, ["up", "up", "slow", "cold-start", "down"])
    got = poller.uptime(db, proj.id, 24)
    assert got["checks"] == 5 and got["up"] == 4 and got["down"] == 1
    assert got["uptime_pct"] == 80.0


def test_uptime_empty_window_is_null_not_100(db):
    user = _make_user(db)
    proj = _make_project(db, user.id)
    got = poller.uptime(db, proj.id, 24)
    assert got["checks"] == 0 and got["uptime_pct"] is None


def test_uptime_ignores_old_checks(db):
    user = _make_user(db)
    proj = _make_project(db, user.id)
    _seed_checks(db, proj.id, ["down"], minutes_ago=60 * 25)  # > 24 h
    _seed_checks(db, proj.id, ["up"], minutes_ago=10)
    got = poller.uptime(db, proj.id, 24)
    assert got["checks"] == 1 and got["uptime_pct"] == 100.0


def test_consecutive_failures(db):
    user = _make_user(db)
    proj = _make_project(db, user.id)
    _seed_checks(db, proj.id, ["up", "down", "down"])
    assert poller.consecutive_failures(db, proj.id) == 2
    _seed_checks(db, proj.id, ["up"], minutes_ago=1)
    assert poller.consecutive_failures(db, proj.id) == 0


# ---------- uptime-days (redesign round 4) ---------------------------------
def _seed_day(db, project_id, day_offset, results):
    # One check per result on the UTC calendar day `day_offset` days
    # ago (0 = today), at noon so no timezone edge can move the day.
    now = utcnow_naive()
    day = (now - timedelta(days=day_offset)).date()
    from datetime import datetime, time as dtime
    at = datetime.combine(day, dtime(12, 0))
    for result in results:
        db.add(Check(project_id=project_id, result=result,
                     response_ms=100, checked_at=at))
    db.commit()


def test_uptime_days_groups_by_day(db):
    user = _make_user(db)
    proj = _make_project(db, user.id)
    _seed_day(db, proj.id, 2, ["up", "up", "down"])   # partial
    _seed_day(db, proj.id, 1, ["up", "slow"])         # up
    _seed_day(db, proj.id, 0, ["down"])               # down
    got = poller.uptime_days(db, proj.id, 3)
    assert [g["status"] for g in got] == ["partial", "up", "down"]
    assert got[0]["checks"] == 3 and got[0]["up"] == 2 and got[0]["down"] == 1
    assert got[1]["checks"] == 2 and got[2]["checks"] == 1
    assert got[2]["date"] == utcnow_naive().date().isoformat()


def test_uptime_days_empty_is_none_not_green(db):
    user = _make_user(db)
    proj = _make_project(db, user.id)
    got = poller.uptime_days(db, proj.id, 3)
    assert len(got) == 3
    assert all(g["status"] == "none" and g["checks"] == 0 for g in got)


def test_uptime_days_endpoint(client, db):
    # Same pattern as test_batch3: register + login, create the
    # project through the API (so it belongs to the logged-in user),
    # seed checks directly, then read the endpoint.
    from conftest import login
    register_and_verify(client, EMAIL, "pw123456")
    r = login(client, EMAIL, "pw123456")
    assert r.status_code == 200, r.text
    r = client.post("/api/v1/projects",
                    json={"name": "P", "type": "website",
                          "live_url": "https://example.com",
                          "health_url": "https://example.com",
                          "check_interval_minutes": 5, "tier": "free"},
                    headers=mut_headers(client))
    assert r.status_code == 201, r.text
    pid = r.json()["id"]
    _seed_day(db, pid, 1, ["up", "down"])
    res = client.get(f"/api/v1/projects/{pid}/uptime-days?days=2")
    assert res.status_code == 200, res.text
    got = res.json()
    assert len(got) == 2
    # Oldest first: yesterday is the seeded partial day, today has
    # no checks yet.
    assert got[0]["status"] == "partial" and got[0]["checks"] == 2
    assert got[1]["status"] == "none" and got[1]["checks"] == 0
    # Someone else's project is a 404, not a leak.
    other = _make_user(db, "other@example.com")
    other_proj = _make_project(db, other.id, name="Q")
    res = client.get(f"/api/v1/projects/{other_proj.id}/uptime-days?days=2")
    assert res.status_code == 404


# ---------- API endpoints ---------------------------------------------------
def _api_project(client):
    register_and_verify(client, EMAIL)
    r = login(client, EMAIL)
    assert r.status_code == 200, r.text
    r = client.post("/api/v1/projects",
                    json={"name": "Web", "live_url": "https://example.com"},
                    headers=mut_headers(client))
    assert r.status_code == 201, r.text
    return r.json()


def test_status_endpoint_no_checks_yet(client):
    proj = _api_project(client)
    r = client.get(f"/api/v1/projects/{proj['id']}/status")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["latest_check"] is None
    assert body["uptime_24h"]["uptime_pct"] is None
    assert body["consecutive_failures"] == 0
    assert body["check_url"] == "https://example.com"


def test_checks_and_uptime_endpoints(client, db):
    proj = _api_project(client)
    _seed_checks(db, proj["id"], ["up", "down", "up"])
    r = client.get(f"/api/v1/projects/{proj['id']}/checks")
    assert r.status_code == 200, r.text
    rows = r.json()
    assert len(rows) == 3 and rows[0]["result"] in ("up", "down")
    r = client.get(f"/api/v1/projects/{proj['id']}/checks?limit=1")
    assert len(r.json()) == 1
    r = client.get(f"/api/v1/projects/{proj['id']}/uptime?hours=24")
    assert r.status_code == 200, r.text
    assert r.json()["uptime_pct"] == pytest.approx(66.67, abs=0.01)
    r = client.get(f"/api/v1/projects/{proj['id']}/uptime?hours=99999")
    assert r.json()["hours"] == 720  # clamped


def test_status_requires_auth(client):
    r = client.get("/api/v1/projects/999/status")
    assert r.status_code == 401


def test_check_now_records_a_row(client, monkeypatch):
    proj = _api_project(client)

    async def handler(request):
        return httpx.Response(200)

    monkeypatch.setattr(
        poller, "make_client",
        lambda transport=None: httpx.AsyncClient(
            transport=_transport(handler), follow_redirects=True))
    r = client.post(f"/api/v1/projects/{proj['id']}/check-now",
                    headers=mut_headers(client))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] is True and body["check"]["result"] == "up"
    r = client.get(f"/api/v1/projects/{proj['id']}/checks")
    assert len(r.json()) == 1


def test_check_now_without_url(client):
    register_and_verify(client, EMAIL)
    assert login(client, EMAIL).status_code == 200
    r = client.post("/api/v1/projects",
                    json={"name": "LocalOnly"},
                    headers=mut_headers(client))
    assert r.status_code == 201, r.text
    pid = r.json()["id"]
    r = client.post(f"/api/v1/projects/{pid}/check-now",
                    headers=mut_headers(client))
    assert r.status_code == 200, r.text
    assert r.json()["ok"] is False


def test_check_now_rate_limited(client, monkeypatch):
    proj = _api_project(client)

    async def handler(request):
        return httpx.Response(200)

    monkeypatch.setattr(
        poller, "make_client",
        lambda transport=None: httpx.AsyncClient(
            transport=_transport(handler), follow_redirects=True))
    h = mut_headers(client)
    statuses = []
    for _ in range(31):
        statuses.append(client.post(
            f"/api/v1/projects/{proj['id']}/check-now",
            headers=mut_headers(client)).status_code)
    assert statuses.count(200) == 30
    assert statuses[-1] == 429


# ---------- checks ?since (redesign round 6) --------------------------------
def test_checks_since_filters_to_window(client, db):
    # One old check (> 2 h ago) and one recent check, then ask for
    # only the recent window: the old row must not come back.
    register_and_verify(client, EMAIL, "pw123456")
    r = login(client, EMAIL, "pw123456")
    assert r.status_code == 200, r.text
    r = client.post("/api/v1/projects",
                    json={"name": "P", "type": "website",
                          "live_url": "https://example.com",
                          "health_url": "https://example.com",
                          "check_interval_minutes": 5, "tier": "free"},
                    headers=mut_headers(client))
    assert r.status_code == 201, r.text
    pid = r.json()["id"]
    _seed_checks(db, pid, ["up"], minutes_ago=60 * 3)   # 3 h ago
    _seed_checks(db, pid, ["up"], minutes_ago=10)      # 10 min ago
    since = (utcnow_naive() - timedelta(hours=1)).isoformat() + "Z"
    res = client.get(f"/api/v1/projects/{pid}/checks?since={since}")
    assert res.status_code == 200, res.text
    got = res.json()
    assert len(got) == 1
    # An unparseable since is a 422, never silently ignored.
    res = client.get(f"/api/v1/projects/{pid}/checks?since=not-a-date")
    assert res.status_code == 422
