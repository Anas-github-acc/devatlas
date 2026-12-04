"""Batch 5 — integrations (GitHub + Render groundwork).

Provider HTTP is monkeypatched at the integrations module's fetcher
functions; everything else (auth, owner scoping, storage, dedupe)
runs for real.
"""
import pytest

from app import config, integrations
from app.models import Deploy, Integration, Project, User
from tests.conftest import login, mut_headers, register_and_verify


def _project(db, user_id: int, slug: str = "integ", **kw) -> Project:
    p = Project(user_id=user_id, name=slug.title(), slug=slug, **kw)
    db.add(p)
    db.commit()
    db.refresh(p)
    return p


def _user(db, email: str = "integ@example.com") -> User:
    u = User(email=email, password_hash="x", email_verified=True)
    db.add(u)
    db.commit()
    db.refresh(u)
    return u


# ------------------------------------------------------------------ #
# GitHub sync                                                         #
# ------------------------------------------------------------------ #

def test_github_sync_stores_snapshot(db, monkeypatch):
    user = _user(db)
    project = _project(db, user.id, repo_url="https://github.com/Khalid635/rung")

    def fake_get(path):
        if path == "/repos/Khalid635/rung":
            return 200, {
                "html_url": "https://github.com/Khalid635/rung",
                "default_branch": "main",
                "pushed_at": "2026-12-03T10:00:00Z",
                "open_issues_count": 3,
            }
        if path.startswith("/repos/Khalid635/rung/commits"):
            return 200, [{
                "sha": "93d15bd1234567",
                "html_url": "https://github.com/Khalid635/rung/commit/93d15bd",
                "commit": {
                    "message": "Batch 17: static hero\n\nlong body",
                    "author": {"name": "Khalid", "date": "2026-11-30T13:48:00Z"},
                },
            }]
        if path.startswith("/repos/Khalid635/rung/pulls"):
            return 200, [{"id": 1}, {"id": 2}]
        raise AssertionError(path)

    monkeypatch.setattr(integrations, "github_get", fake_get)
    row = integrations.sync_github(db, project)
    assert row.last_status == "ok"
    assert row.external_id == "Khalid635/rung"
    out = integrations.github_out(db, project)
    assert out["data"]["last_commit"]["sha"] == "93d15bd"
    assert out["data"]["last_commit"]["message"] == "Batch 17: static hero"
    assert out["data"]["open_prs"] == 2
    assert out["last_synced_at"] is not None


def test_github_sync_404_is_state_not_crash(db, monkeypatch):
    user = _user(db)
    project = _project(db, user.id, repo_url="https://github.com/Khalid635/gone")
    monkeypatch.setattr(integrations, "github_get", lambda path: (404, {"message": "Not Found"}))
    row = integrations.sync_github(db, project)
    assert row.last_status == "error"
    assert "not found" in row.last_error.lower()


def test_github_sync_without_repo_url(db):
    user = _user(db)
    project = _project(db, user.id, repo_url=None)
    row = integrations.sync_github(db, project)
    assert row.last_status == "no_repo"


def test_parse_github_repo_variants():
    assert integrations.parse_github_repo("https://github.com/a/b") == "a/b"
    assert integrations.parse_github_repo("https://github.com/a/b.git") == "a/b"
    assert integrations.parse_github_repo("git@github.com:a/b.git") == "a/b"
    assert integrations.parse_github_repo("https://example.com/a/b") is None
    assert integrations.parse_github_repo(None) is None
    assert integrations.parse_github_repo("") is None


# ------------------------------------------------------------------ #
# Render sync                                                         #
# ------------------------------------------------------------------ #

def test_render_sync_not_configured_without_key(db, monkeypatch):
    monkeypatch.setattr(config, "RENDER_API_KEY", "")
    user = _user(db)
    project = _project(db, user.id)
    row = integrations.sync_render(db, project)
    assert row.last_status == "not_configured"
    out = integrations.render_out(db, project)
    assert out["key_configured"] is False
    assert out["deploys"] == []


def test_render_sync_needs_service_id(db, monkeypatch):
    monkeypatch.setattr(config, "RENDER_API_KEY", "rnd_test")
    user = _user(db)
    project = _project(db, user.id)
    row = integrations.sync_render(db, project)
    assert row.last_status == "needs_service_id"


def test_render_sync_upserts_deploys(db, monkeypatch):
    monkeypatch.setattr(config, "RENDER_API_KEY", "rnd_test")
    user = _user(db)
    project = _project(db, user.id)
    row = integrations.get_or_create(db, project.id, "render")
    row.external_id = "srv-abcdefghij1234"
    db.commit()

    payload = [{
        "deploy": {
            "id": "dep-1",
            "status": "live",
            "createdAt": "2026-12-03T05:20:00Z",
            "finishedAt": "2026-12-03T05:23:44Z",
            "commit": {"id": "a01ffff9999", "message": "Revive on Neon"},
        }
    }, {
        "deploy": {
            "id": "dep-2",
            "status": "build_failed",
            "createdAt": "2026-12-03T05:10:00Z",
            "finishedAt": "2026-12-03T05:11:00Z",
            "commit": {"id": "badbad1", "message": "Broken"},
        }
    }]
    monkeypatch.setattr(integrations, "render_get", lambda path: (200, payload))
    row = integrations.sync_render(db, project)
    assert row.last_status == "ok"
    deploys = db.query(Deploy).filter_by(project_id=project.id).all()
    assert len(deploys) == 2
    live = next(d for d in deploys if d.external_id == "dep-1")
    assert live.status == "live"
    assert live.commit_sha == "a01ffff"
    assert live.duration_s == 224

    # Re-sync: same payload must not duplicate rows.
    integrations.sync_render(db, project)
    assert db.query(Deploy).filter_by(project_id=project.id).count() == 2


# ------------------------------------------------------------------ #
# Endpoints                                                           #
# ------------------------------------------------------------------ #

def _make_project_via_api(client, headers, name="Integ Proj", **kw):
    r = client.post("/api/v1/projects", json={"name": name, **kw}, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_integrations_endpoints_auth_and_owner_isolation(client):
    register_and_verify(client, "integ-a@example.com")
    login(client, "integ-a@example.com")
    ha = mut_headers(client)
    pid = _make_project_via_api(client, ha, repo_url="https://github.com/a/b")

    r = client.get(f"/api/v1/projects/{pid}/integrations", headers=ha)
    assert r.status_code == 200
    body = r.json()
    assert body["github"]["repo"] == "a/b"
    assert body["render"]["key_configured"] is False

    register_and_verify(client, "integ-b@example.com")
    login(client, "integ-b@example.com")
    hb = mut_headers(client)
    assert client.get(f"/api/v1/projects/{pid}/integrations", headers=hb).status_code == 404
    assert client.post(f"/api/v1/projects/{pid}/integrations/github/sync", headers=hb).status_code == 404
    assert client.put(f"/api/v1/projects/{pid}/integrations/render",
                      json={"service_id": "srv-abcdefghij1234"}, headers=hb).status_code == 404

    client.post("/api/v1/auth/logout", headers=hb)
    assert client.get(f"/api/v1/projects/{pid}/integrations").status_code == 401


def test_render_service_id_validation(client):
    register_and_verify(client, "integ-c@example.com")
    login(client, "integ-c@example.com")
    h = mut_headers(client)
    pid = _make_project_via_api(client, h, name="Render Proj")
    bad = client.put(f"/api/v1/projects/{pid}/integrations/render",
                     json={"service_id": "not-a-service"}, headers=h)
    assert bad.status_code == 422
    good = client.put(f"/api/v1/projects/{pid}/integrations/render",
                      json={"service_id": "srv-abcdefghij1234"}, headers=h)
    assert good.status_code == 200
    assert good.json()["render"]["service_id"] == "srv-abcdefghij1234"


def test_github_sync_endpoint_with_mock(client, monkeypatch):
    register_and_verify(client, "integ-d@example.com")
    login(client, "integ-d@example.com")
    h = mut_headers(client)
    pid = _make_project_via_api(client, h, name="GH Proj",
                                repo_url="https://github.com/Khalid635/devatlas")

    def fake_get(path):
        if path == "/repos/Khalid635/devatlas":
            return 200, {"html_url": "https://github.com/Khalid635/devatlas",
                         "default_branch": "main", "pushed_at": None,
                         "open_issues_count": 0}
        if "/commits" in path:
            return 200, []
        return 200, []

    monkeypatch.setattr(integrations, "github_get", fake_get)
    r = client.post(f"/api/v1/projects/{pid}/integrations/github/sync", headers=h)
    assert r.status_code == 200
    assert r.json()["github"]["last_status"] == "ok"


def test_render_sync_endpoint_not_configured(client, monkeypatch):
    monkeypatch.setattr(config, "RENDER_API_KEY", "")
    register_and_verify(client, "integ-e@example.com")
    login(client, "integ-e@example.com")
    h = mut_headers(client)
    pid = _make_project_via_api(client, h, name="Render NC")
    r = client.post(f"/api/v1/projects/{pid}/integrations/render/sync", headers=h)
    assert r.status_code == 200
    assert r.json()["render"]["last_status"] == "not_configured"
