"""Batch 7 — local agent.

Covers: agent/service CRUD (auth, owner isolation, one-time token,
slug/project-link rules), report ingest (token auth, CSRF-exempt
bearer path, classification incl. expected_status and >= 500,
unknown-slug rejection, disabled services), incident open/resolve
from agent checks, overview buckets (fresh vs stale agent ->
laptop_off), down_now freshness, and the stale threshold.
"""
from datetime import timedelta

import pytest

from app import incidents, local_agent
from app.db import SessionLocal
from app.localtime import utcnow_naive
from app.models import Check, Incident, LocalAgent, LocalService, Project, User
from tests.conftest import login, mut_headers, register_and_verify

EMAIL = "batch7@example.com"
OTHER = "batch7-other@example.com"
PASSWORD = "batch7-password-123"


def _auth_client(client, email=EMAIL):
    register_and_verify(client, email, PASSWORD)
    login(client, email, PASSWORD)
    return client


def _make_agent(client, name="Khalid laptop"):
    r = client.post("/api/v1/agents", json={"name": name},
                    headers=mut_headers(client))
    assert r.status_code == 201, r.text
    return r.json()


def _make_service(client, agent_id, **kw):
    body = {"name": "n8n", "kind": "http", "host": "127.0.0.1",
            "port": 5678, "path": "/healthz", **kw}
    r = client.post(f"/api/v1/agents/{agent_id}/services", json=body,
                    headers=mut_headers(client))
    assert r.status_code == 201, r.text
    return r.json()


def _report(client, token, services, **kw):
    body = {"agent_version": "1.0.0", "hostname": "DESKTOP-TEST",
            "host": {"mem_used_pct": 55.0, "disk_free_gb": 30.0},
            "services": services, **kw}
    return client.post("/api/v1/agent/report", json=body,
                       headers={"Authorization": f"Bearer {token}"})


def _fact(slug="n8n", reachable=True, status=200, ms=40, note=None):
    return {"slug": slug, "reachable": reachable,
            "status_code": status, "response_ms": ms, "note": note}


def _checks(project_id):
    with SessionLocal() as db:
        return (db.query(Check).filter_by(project_id=project_id)
                .order_by(Check.id).all())


# ------------------------------------------------------------------ #
# Agent CRUD                                                          #
# ------------------------------------------------------------------ #

def test_agent_endpoints_require_auth(client):
    assert client.get("/api/v1/agents").status_code == 401
    assert client.post("/api/v1/agents", json={"name": "x"},
                       headers=mut_headers(client)).status_code == 401


def test_create_agent_returns_token_once(client):
    _auth_client(client)
    made = _make_agent(client)
    assert made["token"]
    assert made["agent"]["name"] == "Khalid laptop"
    assert made["agent"]["stale"] is True  # never reported yet
    listed = client.get("/api/v1/agents").json()
    assert len(listed) == 1
    assert "token" not in listed[0]
    assert "token_hash" not in listed[0]
    # Only the hash is stored.
    with SessionLocal() as db:
        row = db.query(LocalAgent).first()
        assert row.token_hash != made["token"]
        assert len(row.token_hash) == 64


def test_agent_owner_isolation(client):
    _auth_client(client)
    made = _make_agent(client)
    agent_id = made["agent"]["id"]
    client.post("/api/v1/auth/logout", headers=mut_headers(client))
    _auth_client(client, OTHER)
    assert client.get("/api/v1/agents").json() == []
    r = client.delete(f"/api/v1/agents/{agent_id}",
                      headers=mut_headers(client))
    assert r.status_code == 404


def test_delete_agent_kills_token_and_services(client):
    _auth_client(client)
    made = _make_agent(client)
    agent_id, token = made["agent"]["id"], made["token"]
    _make_service(client, agent_id)
    r = client.delete(f"/api/v1/agents/{agent_id}",
                      headers=mut_headers(client))
    assert r.status_code == 200, r.text
    assert _report(client, token, [_fact()]).status_code == 401
    with SessionLocal() as db:
        assert db.query(LocalService).count() == 0
        # The project survives as a plain local-only project.
        assert db.query(Project).count() == 1


# ------------------------------------------------------------------ #
# Service CRUD                                                        #
# ------------------------------------------------------------------ #

def test_create_service_autocreates_local_project(client):
    _auth_client(client)
    made = _make_agent(client)
    svc = _make_service(client, made["agent"]["id"])
    assert svc["slug"] == "n8n"
    project = client.get(f"/api/v1/projects/{svc['project_id']}").json()
    assert project["type"] == "local"
    assert project["local_only"] is True
    assert project["verified"] is False


def test_create_service_link_rules(client):
    _auth_client(client)
    made = _make_agent(client)
    agent_id = made["agent"]["id"]
    # A poller-monitored project cannot gain a second checker.
    polled = client.post(
        "/api/v1/projects",
        json={"name": "Polled", "live_url": "https://example.com"},
        headers=mut_headers(client)).json()
    r = client.post(f"/api/v1/agents/{agent_id}/services",
                    json={"name": "x", "port": 1,
                          "project_id": polled["id"]},
                    headers=mut_headers(client))
    assert r.status_code == 422, r.text
    # Duplicate slug on the same agent is a 422.
    _make_service(client, agent_id)
    r = client.post(f"/api/v1/agents/{agent_id}/services",
                    json={"name": "n8n again", "slug": "n8n", "port": 1},
                    headers=mut_headers(client))
    assert r.status_code == 422, r.text
    # Bad kind / path are 422s.
    r = client.post(f"/api/v1/agents/{agent_id}/services",
                    json={"name": "bad", "kind": "udp", "port": 1},
                    headers=mut_headers(client))
    assert r.status_code == 422, r.text
    r = client.post(f"/api/v1/agents/{agent_id}/services",
                    json={"name": "bad", "port": 1, "path": "nope"},
                    headers=mut_headers(client))
    assert r.status_code == 422, r.text


def test_link_existing_local_project(client):
    _auth_client(client)
    made = _make_agent(client)
    svc = _make_service(client, made["agent"]["id"])
    # Second service for the same project -> 422.
    r = client.post(f"/api/v1/agents/{made['agent']['id']}/services",
                    json={"name": "dup", "port": 2,
                          "project_id": svc["project_id"]},
                    headers=mut_headers(client))
    assert r.status_code == 422, r.text


# ------------------------------------------------------------------ #
# Report ingest                                                       #
# ------------------------------------------------------------------ #

def test_report_requires_valid_token(client):
    _auth_client(client)
    made = _make_agent(client)
    _make_service(client, made["agent"]["id"])
    assert _report(client, "wrong-token", [_fact()]).status_code == 401
    assert client.post("/api/v1/agent/report",
                       json={"services": [_fact()]}).status_code == 401
    # X-Agent-Token works too, and no CSRF headers are needed
    # (bearer auth carries no ambient authority).
    r = client.post("/api/v1/agent/report",
                    json={"services": [_fact()]},
                    headers={"X-Agent-Token": made["token"]})
    assert r.status_code == 200, r.text


def test_report_writes_checks_and_stamps_agent(client):
    _auth_client(client)
    made = _make_agent(client)
    svc = _make_service(client, made["agent"]["id"])
    r = _report(client, made["token"], [_fact()])
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["accepted"] == 1 and body["rejected"] == []
    rows = _checks(svc["project_id"])
    assert len(rows) == 1
    assert rows[0].result == "up" and rows[0].response_ms == 40
    agents = client.get("/api/v1/agents").json()
    assert agents[0]["stale"] is False
    assert agents[0]["hostname"] == "DESKTOP-TEST"
    assert agents[0]["host"]["mem_used_pct"] == 55.0
    # A good report verifies the local project (agent wording).
    project = client.get(f"/api/v1/projects/{svc['project_id']}").json()
    assert project["verified"] is True
    assert "local agent" in project["verified_note"]


def test_report_classification(client):
    _auth_client(client)
    made = _make_agent(client)
    svc = _make_service(client, made["agent"]["id"], slow_ms=2000)
    pid = svc["project_id"]
    cases = [
        (_fact(status=200, ms=2500), "slow"),      # past slow_ms
        (_fact(status=500, ms=30), "down"),        # 5xx
        (_fact(reachable=False, status=None, ms=None,
               note="ConnectionRefusedError"), "down"),
        (_fact(status=404, ms=30), "up"),          # < 500 answered
    ]
    for fact, expected in cases:
        assert _report(client, made["token"], [fact]).status_code == 200
        assert _checks(pid)[-1].result == expected


def test_report_expected_status(client):
    _auth_client(client)
    made = _make_agent(client)
    svc = _make_service(client, made["agent"]["id"],
                        expected_status=200)
    pid = svc["project_id"]
    _report(client, made["token"], [_fact(status=404, ms=30)])
    assert _checks(pid)[-1].result == "down"
    _report(client, made["token"], [_fact(status=200, ms=30)])
    assert _checks(pid)[-1].result == "up"


def test_report_unknown_slug_and_disabled_service(client):
    _auth_client(client)
    made = _make_agent(client)
    agent_id = made["agent"]["id"]
    svc = _make_service(client, agent_id)
    r = _report(client, made["token"],
                [_fact(), _fact(slug="ghost")])
    assert r.status_code == 200, r.text
    assert r.json()["accepted"] == 1
    assert r.json()["rejected"] == ["ghost"]
    # Disabled service: report accepted, no check written.
    client.patch(f"/api/v1/agents/{agent_id}/services/{svc['id']}",
                 json={"enabled": False}, headers=mut_headers(client))
    before = len(_checks(svc["project_id"]))
    r = _report(client, made["token"], [_fact()])
    assert r.json()["accepted"] == 0
    assert len(_checks(svc["project_id"])) == before


def test_report_validation(client):
    _auth_client(client)
    made = _make_agent(client)
    _make_service(client, made["agent"]["id"])
    bad = _fact(ms=-5)
    assert _report(client, made["token"], [bad]).status_code == 422
    bad = _fact(status=99)
    assert _report(client, made["token"], [bad]).status_code == 422


# ------------------------------------------------------------------ #
# Incidents + overview buckets from agent checks                      #
# ------------------------------------------------------------------ #

def test_agent_down_opens_incident_and_recovers(client):
    _auth_client(client)
    made = _make_agent(client)
    svc = _make_service(client, made["agent"]["id"])
    down = _fact(reachable=False, status=None, ms=None)
    _report(client, made["token"], [down])
    _report(client, made["token"], [down])
    with SessionLocal() as db:
        inc = db.query(Incident).filter_by(
            project_id=svc["project_id"]).one()
        assert inc.status == "open" and inc.trigger == "down"
    _report(client, made["token"], [_fact()])
    with SessionLocal() as db:
        inc = db.query(Incident).filter_by(
            project_id=svc["project_id"]).one()
        assert inc.status == "resolved"
        assert inc.resolution == "recovered"


def test_overview_buckets_fresh_and_stale(client):
    _auth_client(client)
    made = _make_agent(client)
    svc = _make_service(client, made["agent"]["id"])
    _report(client, made["token"],
            [_fact(reachable=False, status=None, ms=None)])
    overview = client.get("/api/v1/projects/overview").json()
    item = overview["projects"][0]
    assert item["local"]["agent_stale"] is False
    assert overview["summary"]["down"] == 1
    assert overview["summary"]["laptop_off"] == 0
    # Agent goes silent past the stale window: laptop_off, not down.
    with SessionLocal() as db:
        agent = db.query(LocalAgent).one()
        agent.last_seen_at = utcnow_naive() - timedelta(
            seconds=local_agent.STALE_AFTER_S + 60)
        db.commit()
    overview = client.get("/api/v1/projects/overview").json()
    item = overview["projects"][0]
    assert item["local"]["agent_stale"] is True
    assert overview["summary"]["laptop_off"] == 1
    assert overview["summary"]["down"] == 0
    # down_now agrees: stale-agent downs are history, not outages.
    with SessionLocal() as db:
        user = db.query(User).filter_by(email=EMAIL).one()
        assert incidents.summary(db, user.id)["down_now"] == 0


def test_overview_fresh_agent_no_report_yet(client):
    _auth_client(client)
    made = _make_agent(client)
    _make_service(client, made["agent"]["id"])
    # Agent reports (host only, no service rows) -> fresh, waiting.
    _report(client, made["token"], [])
    overview = client.get("/api/v1/projects/overview").json()
    assert overview["summary"]["local_only"] == 1
    assert overview["summary"]["laptop_off"] == 0
    assert overview["projects"][0]["local"]["agent_stale"] is False


def test_check_now_on_agent_project_is_honest(client):
    _auth_client(client)
    made = _make_agent(client)
    svc = _make_service(client, made["agent"]["id"])
    r = client.post(f"/api/v1/projects/{svc['project_id']}/check-now",
                    headers=mut_headers(client))
    assert r.status_code == 200, r.text
    assert r.json()["ok"] is False
    assert "agent" in r.json()["detail"]


def test_status_endpoint_carries_local_block(client):
    _auth_client(client)
    made = _make_agent(client)
    svc = _make_service(client, made["agent"]["id"])
    _report(client, made["token"], [_fact()])
    status = client.get(
        f"/api/v1/projects/{svc['project_id']}/status").json()
    assert status["local"]["service_slug"] == "n8n"
    assert status["local"]["target"] == "127.0.0.1:5678/healthz"
    assert status["latest_check"]["result"] == "up"


# ------------------------------------------------------------------ #
# Unit: stale + classify                                              #
# ------------------------------------------------------------------ #

def test_is_stale_thresholds(db):
    agent = LocalAgent(user_id=1, name="a", token_hash="x")
    assert local_agent.is_stale(agent) is True  # never seen
    now = utcnow_naive()
    agent.last_seen_at = now - timedelta(seconds=60)
    assert local_agent.is_stale(agent, now) is False
    agent.last_seen_at = now - timedelta(
        seconds=local_agent.STALE_AFTER_S + 1)
    assert local_agent.is_stale(agent, now) is True


def test_classify_tcp(db):
    svc = LocalService(kind="tcp", slow_ms=100)
    assert local_agent.classify_report(
        svc, {"reachable": True, "status_code": None,
              "response_ms": 50})["result"] == "up"
    assert local_agent.classify_report(
        svc, {"reachable": True, "status_code": None,
              "response_ms": 500})["result"] == "slow"
    assert local_agent.classify_report(
        svc, {"reachable": False, "status_code": None,
              "response_ms": None})["result"] == "down"
