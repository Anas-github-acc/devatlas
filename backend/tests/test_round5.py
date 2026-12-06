"""Redesign round 5 tests: slow threshold 2 s + local-only / no-live-URL
status model.

- SLOW_MS is 2000: the audit found DOVIRA answering in ~4.1 s still
  reading as "up" while the Slow tile read 0.
- projects.local_only (migration 0003): a project that runs only on
  the owner's laptop is never polled and never buckets as "down" —
  its old failed rows stay in the table but must not drive the
  dashboard. Projects with no URL at all bucket as "no_live_url",
  not "unverified".
- local_only is server-determined (like verified): the API rejects
  it in create/update bodies.
"""
import asyncio
from datetime import timedelta

import httpx

from app import poller
from app.db import SessionLocal
from app.localtime import utcnow_naive
from app.models import Check, Project

from conftest import (
    login,
    mut_headers,
    register_and_verify,
)

EMAIL = "round5@example.com"
PASSWORD = "Round5-pass-123"


def _run(coro):
    return asyncio.run(coro)


def _login_client(client):
    register_and_verify(client, EMAIL, PASSWORD)
    r = login(client, EMAIL, PASSWORD)
    assert r.status_code == 200, r.text


def _make_project(client, name, url="https://example.com"):
    r = client.post(
        "/api/v1/projects",
        json={"name": name, "type": "website", "live_url": url,
              "health_url": url, "check_interval_minutes": 5,
              "tier": "free"},
        headers=mut_headers(client),
    )
    assert r.status_code == 201, r.text
    return r.json()


def _set_local_only(project_id, value=True):
    with SessionLocal() as db:
        row = db.get(Project, project_id)
        row.local_only = value
        db.commit()


def _seed_check(project_id, result, minutes_ago=5, ms=120, code=200,
                note=None):
    with SessionLocal() as db:
        row = Check(
            project_id=project_id, status_code=code, response_ms=ms,
            result=result, note=note,
            checked_at=utcnow_naive() - timedelta(minutes=minutes_ago))
        db.add(row)
        db.commit()
        return row.id


# ---------- slow threshold ------------------------------------------------
def test_slow_threshold_is_two_seconds():
    assert poller.SLOW_MS == 2000


def test_classify_slow_at_two_seconds():
    # The DOVIRA case: ~4.1 s must be slow, not up.
    assert poller.classify(200, 4100) == "slow"
    assert poller.classify(200, 2001) == "slow"
    assert poller.classify(200, 2000) == "up"  # boundary: > is slow
    assert poller.classify(200, 1999) == "up"
    assert poller.classify(200, 120) == "up"
    assert poller.classify(500, 100) == "down"
    assert poller.classify(404, 300) == "up"  # 404 counts as alive


# ---------- local_only is server-determined --------------------------------
def test_create_project_rejects_local_only(client):
    _login_client(client)
    r = client.post(
        "/api/v1/projects",
        json={"name": "Sneaky", "type": "website",
              "live_url": "https://example.com", "local_only": True},
        headers=mut_headers(client),
    )
    assert r.status_code == 422, r.text


# ---------- poller skips local-only ----------------------------------------
def test_poller_skips_local_only_project(db):
    from app.models import User

    user = User(email="r5poll@example.com", password_hash="x",
                email_verified=True)
    db.add(user)
    db.commit()
    db.refresh(user)
    proj = Project(user_id=user.id, name="local", slug="local",
                   type="automation", live_url="http://localhost:5678",
                   health_url="http://localhost:5678",
                   check_interval_minutes=5, verified=True,
                   local_only=True)
    db.add(proj)
    db.commit()
    db.refresh(proj)

    assert proj not in poller.due_projects(db)
    assert poller.check_url_for(proj) is None

    async def handler(request):
        return httpx.Response(200)

    rows = _run(poller.run_poll_cycle(
        db_factory=SessionLocal,
        transport=httpx.MockTransport(handler)))
    assert rows == []
    assert db.query(Check).count() == 0


def test_check_project_returns_none_for_local_only(db):
    from app.models import User

    user = User(email="r5check@example.com", password_hash="x",
                email_verified=True)
    db.add(user)
    db.commit()
    db.refresh(user)
    proj = Project(user_id=user.id, name="local2", slug="local2",
                   type="automation", live_url="http://localhost:5678",
                   check_interval_minutes=5, local_only=True)
    db.add(proj)
    db.commit()
    db.refresh(proj)

    async def handler(request):
        return httpx.Response(200)

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler),
                               follow_redirects=True)
    row = _run(poller.check_project(db, proj, client))
    assert row is None
    assert db.query(Check).count() == 0


# ---------- overview buckets -----------------------------------------------
def test_overview_buckets_local_only_and_no_live_url(client):
    _login_client(client)
    local = _make_project(client, "Local thing")
    _set_local_only(local["id"], True)
    # Old failed rows (the pre-round-5 noise): they stay in the
    # table, but the project must still bucket as local_only.
    _seed_check(local["id"], "down", minutes_ago=20, ms=None, code=None,
                note="ConnectError")
    _seed_check(local["id"], "down", minutes_ago=5, ms=None, code=None,
                note="ConnectError")
    no_url = _make_project(client, "No URL thing", url=None)
    never = _make_project(client, "Never checked thing")

    r = client.get("/api/v1/projects/overview")
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["summary"] == {"total": 3, "live": 0, "warning": 0,
                               "down": 0, "unverified": 1,
                               "no_live_url": 1, "local_only": 1, "laptop_off": 0}
    assert data["slow_threshold_ms"] == 2000
    by_name = {item["project"]["name"]: item for item in data["projects"]}

    local_item = by_name["Local thing"]
    assert local_item["project"]["local_only"] is True
    assert local_item["check_url"] is None
    # Old rows are kept (history is history), only the bucket changes.
    assert local_item["latest_check"]["result"] == "down"
    assert local_item["consecutive_failures"] == 2

    no_url_item = by_name["No URL thing"]
    assert no_url_item["project"]["local_only"] is False
    assert no_url_item["check_url"] is None
    assert no_url_item["latest_check"] is None

    never_item = by_name["Never checked thing"]
    assert never_item["check_url"] == "https://example.com"
    assert never_item["latest_check"] is None


def test_check_now_local_only_says_so(client):
    _login_client(client)
    local = _make_project(client, "Local now")
    _set_local_only(local["id"], True)
    r = client.post(f"/api/v1/projects/{local['id']}/check-now",
                    headers=mut_headers(client))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] is False
    assert "local" in body["detail"].lower()
    assert body["check"] is None
    with SessionLocal() as db:
        assert db.query(Check).count() == 0
