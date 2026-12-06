"""Batch 3 tests: Overview endpoint (one call for the dashboard).

The endpoint reuses the Batch 2 poller tables — no new polling
logic — so these tests seed Check rows directly and assert the
shape, the summary buckets and the honest empty states.
"""
from datetime import timedelta

from app.db import SessionLocal
from app.localtime import utcnow_naive
from app.models import Check, Project

from conftest import (
    login,
    mut_headers,
    register_and_verify,
)

EMAIL = "batch3@example.com"
PASSWORD = "Batch3-pass-123"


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


def _set_verified(project_id, verified=True):
    with SessionLocal() as db:
        row = db.get(Project, project_id)
        row.verified = verified
        db.commit()


def _archive(project_id):
    with SessionLocal() as db:
        row = db.get(Project, project_id)
        row.archived = True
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


def _login_client(client):
    register_and_verify(client, EMAIL, PASSWORD)
    r = login(client, EMAIL, PASSWORD)
    assert r.status_code == 200, r.text


def test_overview_requires_auth(client):
    r = client.get("/api/v1/projects/overview")
    assert r.status_code == 401


def test_overview_shape_and_summary(client):
    _login_client(client)
    a = _make_project(client, "Up site")
    b = _make_project(client, "Slow site")
    c = _make_project(client, "Down site")
    d = _make_project(client, "Never checked", url=None)
    _set_verified(a["id"], True)
    _set_verified(b["id"], True)
    _set_verified(c["id"], True)
    # A: all up in the last 24 h -> 100.0, 3 checks.
    _seed_check(a["id"], "up", minutes_ago=30, ms=120)
    _seed_check(a["id"], "up", minutes_ago=20, ms=140)
    _seed_check(a["id"], "up", minutes_ago=5, ms=110)
    # B: latest slow -> warning bucket.
    _seed_check(b["id"], "up", minutes_ago=40, ms=130)
    _seed_check(b["id"], "slow", minutes_ago=5, ms=6100)
    # C: 1 up + 2 down -> 33.33, latest down, 2 consecutive failures.
    _seed_check(c["id"], "up", minutes_ago=60, ms=150)
    _seed_check(c["id"], "down", minutes_ago=20, ms=None, code=None,
                note="ConnectError")
    _seed_check(c["id"], "down", minutes_ago=5, ms=None, code=None,
                note="ConnectError")
    # D: no URL, no checks -> latest None, uptime null.

    r = client.get("/api/v1/projects/overview")
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["summary"] == {"total": 4, "live": 1, "warning": 1,
                               "down": 1, "unverified": 0,
                               "no_live_url": 1, "local_only": 0, "laptop_off": 0}
    by_name = {item["project"]["name"]: item for item in data["projects"]}
    assert set(by_name) == {"Up site", "Slow site", "Down site",
                            "Never checked"}

    up = by_name["Up site"]
    assert up["latest_check"]["result"] == "up"
    assert up["latest_check"]["response_ms"] == 110
    assert up["uptime_24h"]["uptime_pct"] == 100.0
    assert up["uptime_24h"]["checks"] == 3
    assert up["consecutive_failures"] == 0
    assert up["check_url"] == "https://example.com"

    slow = by_name["Slow site"]
    assert slow["latest_check"]["result"] == "slow"
    assert slow["uptime_24h"]["uptime_pct"] == 100.0  # slow counts as up

    down = by_name["Down site"]
    assert down["latest_check"]["result"] == "down"
    assert down["uptime_24h"]["uptime_pct"] == 33.33
    assert down["uptime_24h"]["checks"] == 3
    assert down["consecutive_failures"] == 2

    never = by_name["Never checked"]
    assert never["latest_check"] is None
    assert never["uptime_24h"]["uptime_pct"] is None
    assert never["uptime_24h"]["checks"] == 0
    assert never["consecutive_failures"] == 0


def test_overview_cold_start_counts_as_warning(client):
    _login_client(client)
    p = _make_project(client, "Cold site")
    _set_verified(p["id"], True)
    _seed_check(p["id"], "cold-start", minutes_ago=5, ms=18500,
                note="Cold start - woke in 18.5s")
    r = client.get("/api/v1/projects/overview")
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["summary"] == {"total": 1, "live": 0, "warning": 1,
                               "down": 0, "unverified": 0,
                               "no_live_url": 0, "local_only": 0, "laptop_off": 0}
    item = data["projects"][0]
    assert item["latest_check"]["result"] == "cold-start"
    assert "woke in 18.5s" in (item["latest_check"]["note"] or "")


def test_overview_excludes_archived(client):
    _login_client(client)
    a = _make_project(client, "Live site")
    b = _make_project(client, "Archived site")
    _archive(b["id"])
    _seed_check(a["id"], "up", minutes_ago=5)
    r = client.get("/api/v1/projects/overview")
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["summary"]["total"] == 1
    assert [item["project"]["name"] for item in data["projects"]] == [
        "Live site"]


def test_overview_empty(client):
    _login_client(client)
    r = client.get("/api/v1/projects/overview")
    assert r.status_code == 200, r.text
    assert r.json() == {
        "projects": [],
        "summary": {"total": 0, "live": 0, "warning": 0, "down": 0,
                    "unverified": 0, "no_live_url": 0, "local_only": 0, "laptop_off": 0},
        "slow_threshold_ms": 2000,
    }


def test_overview_checked_at_carries_utc_offset(client):
    """Regression (Batch 3): a bare naive ISO string is parsed by
    browsers as LOCAL time, which shifted 'Last checked' by the
    viewer's offset (Dhaka showed 6 h for a minutes-old check).
    The API must say UTC explicitly."""
    from datetime import datetime

    _login_client(client)
    project = _make_project(client, "Rung",
                            url="https://rung-cp.vercel.app")
    _seed_check(project["id"], "up", minutes_ago=5)
    r = client.get("/api/v1/projects/overview")
    assert r.status_code == 200, r.text
    ts = r.json()["projects"][0]["latest_check"]["checked_at"]
    assert ts.endswith("Z"), ts
    assert datetime.fromisoformat(ts.replace("Z", "+00:00")).tzinfo is not None
