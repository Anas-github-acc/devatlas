"""Batch 4 tests: incident lifecycle + endpoints.

The lifecycle tests drive poller.check_project with MockTransport
handlers (same pattern as Batch 2) so incidents are proven through
the real write path, not by poking the incidents module directly.
Endpoint tests go through TestClient with two users for isolation.
"""
import asyncio
from datetime import timedelta

import httpx
import pytest

from app import incidents, poller
from app.db import SessionLocal
from app.localtime import utcnow_naive
from app.models import Check, Incident, Project, User

from conftest import login, mut_headers, register_and_verify

EMAIL = "batch4@example.com"
OTHER = "batch4-other@example.com"


def _make_user(db, email=EMAIL):
    row = User(email=email, password_hash="x", email_verified=True)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _make_project(db, user_id, name="P", url="https://example.com"):
    row = Project(user_id=user_id, name=name, slug=name.lower(),
                  type="website", live_url=url, health_url=url,
                  check_interval_minutes=5, verified=True)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _run(coro):
    return asyncio.run(coro)


def _client_for(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler),
                             follow_redirects=True)


def _check(db, proj, status=200, slow=False, monkeypatch=None):
    async def handler(request):
        if slow:
            await asyncio.sleep(0.2)
        return httpx.Response(status)
    if slow and monkeypatch is not None:
        monkeypatch.setattr(poller, "SLOW_MS", 100)
    return _run(poller.check_project(db, proj, _client_for(handler)))


def _incidents(db, project_id):
    return (db.query(Incident).filter_by(project_id=project_id)
            .order_by(Incident.id).all())


# ---------- lifecycle through the real check path --------------------------

def test_one_down_opens_nothing_two_downs_open(db):
    proj = _make_project(db, _make_user(db).id)
    _check(db, proj, status=500)
    assert _incidents(db, proj.id) == []
    _check(db, proj, status=500)
    incs = _incidents(db, proj.id)
    assert len(incs) == 1
    assert incs[0].status == "open" and incs[0].trigger == "down"
    assert incs[0].ended_at is None
    # started_at is the FIRST failed check, not the confirming one.
    first = (db.query(Check).filter_by(project_id=proj.id)
             .order_by(Check.id).first())
    assert incs[0].started_at == first.checked_at


def test_recovery_resolves_with_duration(db):
    proj = _make_project(db, _make_user(db).id)
    _check(db, proj, status=500)
    _check(db, proj, status=500)
    _check(db, proj, status=200)
    inc = _incidents(db, proj.id)[0]
    assert inc.status == "resolved" and inc.resolution == "recovered"
    assert inc.ended_at is not None and inc.duration_s is not None
    assert inc.duration_s >= 0


def test_slow_check_resolves_down_incident(db, monkeypatch):
    proj = _make_project(db, _make_user(db).id)
    _check(db, proj, status=500)
    _check(db, proj, status=500)
    _check(db, proj, status=200, slow=True, monkeypatch=monkeypatch)
    inc = _incidents(db, proj.id)[0]
    assert inc.status == "resolved"


def test_three_slows_open_slow_incident(db, monkeypatch):
    proj = _make_project(db, _make_user(db).id)
    _check(db, proj, status=200, slow=True, monkeypatch=monkeypatch)
    _check(db, proj, status=200, slow=True, monkeypatch=monkeypatch)
    assert _incidents(db, proj.id) == []
    _check(db, proj, status=200, slow=True, monkeypatch=monkeypatch)
    incs = _incidents(db, proj.id)
    assert len(incs) == 1 and incs[0].trigger == "slow"
    # A fast check resolves it; another slow does not.
    _check(db, proj, status=200, slow=True, monkeypatch=monkeypatch)
    assert _incidents(db, proj.id)[0].status == "open"
    _check(db, proj, status=200)
    assert _incidents(db, proj.id)[0].status == "resolved"


def test_slow_incident_escalates_on_down_run(db, monkeypatch):
    proj = _make_project(db, _make_user(db).id)
    for _ in range(3):
        _check(db, proj, status=200, slow=True, monkeypatch=monkeypatch)
    _check(db, proj, status=500)
    inc = _incidents(db, proj.id)[0]
    assert inc.trigger == "slow" and inc.escalated_at is None
    _check(db, proj, status=500)
    inc = _incidents(db, proj.id)[0]
    assert inc.trigger == "down" and inc.escalated_at is not None
    assert len(_incidents(db, proj.id)) == 1  # same incident


def test_manual_resolve_does_not_reopen_same_run(db):
    user = _make_user(db)
    proj = _make_project(db, user.id)
    _check(db, proj, status=500)
    _check(db, proj, status=500)
    inc = _incidents(db, proj.id)[0]
    incidents.resolve(inc, utcnow_naive(), "manual")
    db.commit()
    # Still down: the same run must not reopen an incident.
    _check(db, proj, status=500)
    assert len(_incidents(db, proj.id)) == 1
    # Recovery, then a fresh failure run opens a new incident.
    _check(db, proj, status=200)
    _check(db, proj, status=500)
    _check(db, proj, status=500)
    incs = _incidents(db, proj.id)
    assert len(incs) == 2 and incs[1].status == "open"


def test_acknowledge_keeps_auto_resolve(db):
    user = _make_user(db)
    proj = _make_project(db, user.id)
    _check(db, proj, status=500)
    _check(db, proj, status=500)
    inc = _incidents(db, proj.id)[0]
    incidents.acknowledge(inc, user.id)
    db.commit()
    assert inc.status == "acknowledged"
    assert inc.acknowledged_by == user.id
    _check(db, proj, status=200)
    inc = _incidents(db, proj.id)[0]
    assert inc.status == "resolved" and inc.resolution == "recovered"


def test_local_only_project_never_opens_incident(db):
    proj = _make_project(db, _make_user(db).id)
    proj.local_only = True
    db.commit()
    assert _check(db, proj, status=500) is None
    assert _incidents(db, proj.id) == []


# ---------- endpoints -------------------------------------------------------

def _seed_incident(client, email=EMAIL):
    """Register+verify+login, create a project + open incident via
    direct rows (endpoint tests don't need the poller)."""
    register_and_verify(client, email, "batch4-password-123")
    login(client, email, "batch4-password-123")
    with SessionLocal() as db:
        user = db.query(User).filter_by(email=email).first()
        proj = _make_project(db, user.id, name="Seeded")
        now = utcnow_naive()
        inc = Incident(project_id=proj.id, started_at=now - timedelta(hours=2),
                       status="open", trigger="down",
                       summary="Down — HTTP 500")
        db.add(inc)
        db.commit()
        db.refresh(inc)
        return proj.id, inc.id


def test_incidents_require_auth(client):
    assert client.get("/api/v1/incidents").status_code == 401
    assert client.get("/api/v1/incidents/summary").status_code == 401


def test_list_and_summary(client):
    proj_id, inc_id = _seed_incident(client)
    r = client.get("/api/v1/incidents")
    assert r.status_code == 200, r.text
    rows = r.json()["incidents"]
    assert len(rows) == 1
    row = rows[0]
    assert row["id"] == inc_id and row["project_id"] == proj_id
    assert row["project_name"] == "Seeded"
    assert row["status"] == "open" and row["kind"] == "down"
    assert row["duration_s"] >= 7200  # live duration for active

    r = client.get("/api/v1/incidents/summary")
    assert r.status_code == 200, r.text
    s = r.json()
    assert s["open"] == 1 and s["active"] == 1
    assert s["mttr_7d_s"] is None  # nothing resolved yet


def test_acknowledge_and_resolve_flow(client):
    _, inc_id = _seed_incident(client)
    r = client.post(f"/api/v1/incidents/{inc_id}/acknowledge",
                    headers=mut_headers(client))
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "acknowledged"
    r = client.post(f"/api/v1/incidents/{inc_id}/resolve",
                    json={"note": "restarted the service"},
                    headers=mut_headers(client))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "resolved" and body["resolution"] == "manual"
    assert "restarted the service" in body["summary"]
    # Resolving twice is a conflict, not a silent success.
    r = client.post(f"/api/v1/incidents/{inc_id}/resolve",
                    headers=mut_headers(client))
    assert r.status_code == 409
    r = client.post(f"/api/v1/incidents/{inc_id}/acknowledge",
                    headers=mut_headers(client))
    assert r.status_code == 409


def test_owner_isolation(client):
    _, inc_id = _seed_incident(client)
    register_and_verify(client, OTHER, "batch4-password-456")
    login(client, OTHER, "batch4-password-456")
    # Foreign incident: list excludes it, detail/mutations 404.
    assert client.get("/api/v1/incidents").json()["incidents"] == []
    assert client.get(f"/api/v1/incidents/{inc_id}").status_code == 404
    r = client.post(f"/api/v1/incidents/{inc_id}/acknowledge",
                    headers=mut_headers(client))
    assert r.status_code == 404


def test_status_filter_and_detail_checks(client):
    proj_id, inc_id = _seed_incident(client)
    with SessionLocal() as db:
        inc = db.get(Incident, inc_id)
        for i in range(3):
            db.add(Check(project_id=proj_id, status_code=500,
                         response_ms=None, result="down", note="HTTP 500",
                         checked_at=inc.started_at + timedelta(minutes=i * 5)))
        db.commit()
    r = client.get("/api/v1/incidents?status=active")
    assert len(r.json()["incidents"]) == 1
    r = client.get("/api/v1/incidents?status=resolved")
    assert r.json()["incidents"] == []
    r = client.get("/api/v1/incidents?status=bogus")
    assert r.status_code == 422
    r = client.get(f"/api/v1/incidents/{inc_id}")
    assert r.status_code == 200, r.text
    assert len(r.json()["checks"]) == 3


def test_check_now_drives_incidents(client, monkeypatch):
    """The manual check path shares write_check, so two failing
    check-now calls open an incident end to end."""
    register_and_verify(client, EMAIL, "batch4-password-123")
    login(client, EMAIL, "batch4-password-123")
    r = client.post("/api/v1/projects",
                    json={"name": "Flaky", "type": "website",
                          "live_url": "https://example.com"},
                    headers=mut_headers(client))
    assert r.status_code == 201, r.text
    pid = r.json()["id"]

    async def handler(request):
        return httpx.Response(500)
    monkeypatch.setattr(
        poller, "make_client",
        lambda transport=None: httpx.AsyncClient(
            transport=httpx.MockTransport(handler),
            follow_redirects=True))
    for _ in range(2):
        r = client.post(f"/api/v1/projects/{pid}/check-now",
                        headers=mut_headers(client))
        assert r.status_code == 200, r.text
    rows = client.get("/api/v1/incidents").json()["incidents"]
    assert len(rows) == 1 and rows[0]["project_id"] == pid
