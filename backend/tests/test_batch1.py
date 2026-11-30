"""Batch 1 tests: auth + project CRUD + security gates."""
import re
from datetime import timedelta

import pyotp
import pytest
from fastapi.testclient import TestClient

from app.localtime import utcnow_naive
from app.models import RefreshToken
from conftest import (
    ORIGIN,
    csrf_token,
    latest_code,
    latest_reset_token,
    login,
    mut_headers,
    register_and_verify,
    sha256_hex,
)

PW = "correct-horse-123"


# ---------- health + headers --------------------------------------------
def test_health_ok(client: TestClient):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    body = r.json()
    assert body["db"] == "ok"
    assert body["alembic"] == "0002"
    assert body["service"] == "devatlas"


def test_security_headers(client: TestClient):
    r = client.get("/api/v1/health")
    assert r.headers["x-frame-options"] == "DENY"
    assert "frame-ancestors 'none'" in r.headers["content-security-policy"]
    assert r.headers["x-content-type-options"] == "nosniff"
    assert "max-age=63072000" in r.headers["strict-transport-security"]


def test_body_too_large_413(client: TestClient):
    h = mut_headers(client)
    h["Content-Type"] = "application/json"
    r = client.post("/api/v1/auth/login", content=b"x" * (1024 * 1024 + 1),
                    headers=h)
    assert r.status_code == 413


# ---------- register / verify / login ------------------------------------
def test_register_verify_login_flow(client: TestClient):
    r = client.post("/api/v1/auth/register",
                    json={"email": "flow@example.com", "password": PW},
                    headers=mut_headers(client))
    assert r.status_code == 201
    assert r.json()["verification_required"] is True
    code = latest_code("flow@example.com")
    assert re.fullmatch(r"\d{6}", code)
    r = client.post("/api/v1/auth/verify-email",
                    json={"email": "flow@example.com", "code": code},
                    headers=mut_headers(client))
    assert r.status_code == 200
    assert "dv_access" in r.headers.get("set-cookie", "")
    r = client.get("/api/v1/auth/me")
    assert r.status_code == 200
    assert r.json()["email"] == "flow@example.com"
    assert r.json()["email_verified"] is True


def test_register_existing_verified_no_enumeration(client: TestClient, db):
    register_and_verify(client, "dup@example.com")
    from app import ratelimit
    from app.models import User
    ratelimit.reset()  # the 1/min resend limit would otherwise 429 here
    before = db.query(User).count()
    r = client.post("/api/v1/auth/register",
                    json={"email": "dup@example.com", "password": PW},
                    headers=mut_headers(client))
    assert r.status_code == 201
    assert r.json()["verification_required"] is True
    assert db.query(User).count() == before


def test_login_wrong_password_and_unknown_email_same_401(client: TestClient):
    register_and_verify(client, "known@example.com")
    h = mut_headers(client)
    r1 = client.post("/api/v1/auth/login",
                     json={"email": "known@example.com", "password": "nope-nope-1"},
                     headers=h)
    r2 = client.post("/api/v1/auth/login",
                     json={"email": "ghost@example.com", "password": "nope-nope-1"},
                     headers=h)
    assert r1.status_code == 401 and r2.status_code == 401
    assert r1.json()["detail"] == r2.json()["detail"]


def test_login_unverified_403(client: TestClient):
    client.post("/api/v1/auth/register",
                json={"email": "unv@example.com", "password": PW},
                headers=mut_headers(client))
    r = login(client, "unv@example.com")
    assert r.status_code == 403


def test_login_lockout_after_5_failures(client: TestClient):
    register_and_verify(client, "lock@example.com")
    h = mut_headers(client)
    for _ in range(5):
        r = client.post("/api/v1/auth/login",
                        json={"email": "lock@example.com", "password": "wrong-pass-1"},
                        headers=h)
        assert r.status_code == 401
    r = client.post("/api/v1/auth/login",
                    json={"email": "lock@example.com", "password": PW},
                    headers=h)
    assert r.status_code == 429


# ---------- CSRF ----------------------------------------------------------
def test_csrf_missing_token_403(client: TestClient):
    register_and_verify(client, "csrf1@example.com")
    assert login(client, "csrf1@example.com").status_code == 200
    r = client.post("/api/v1/projects", json={"name": "X"},
                    headers={"Origin": ORIGIN})
    assert r.status_code == 403
    assert r.json()["detail"] == "csrf_check_failed"


def test_csrf_bad_origin_403(client: TestClient):
    register_and_verify(client, "csrf2@example.com")
    assert login(client, "csrf2@example.com").status_code == 200
    r = client.post("/api/v1/projects", json={"name": "X"},
                    headers={"X-CSRF-Token": csrf_token(client),
                             "Origin": "https://evil.example"})
    assert r.status_code == 403


# ---------- projects CRUD -------------------------------------------------
def _create(client: TestClient, name="Rung", **kw):
    body = {"name": name, "type": "website",
            "live_url": "https://rung-cp.vercel.app",
            "repo_url": "https://github.com/Khalid635/rung",
            "host": "Vercel"}
    body.update(kw)
    return client.post("/api/v1/projects", json=body,
                       headers=mut_headers(client))


def test_projects_crud(client: TestClient):
    register_and_verify(client, "crud@example.com")
    assert login(client, "crud@example.com").status_code == 200
    r = _create(client)
    assert r.status_code == 201, r.text
    p = r.json()
    assert p["verified"] is False  # server-determined, starts unverified
    assert p["slug"] == "rung"
    pid = p["id"]
    r = client.get("/api/v1/projects")
    assert r.status_code == 200 and len(r.json()) == 1
    r = client.get(f"/api/v1/projects/{pid}")
    assert r.json()["name"] == "Rung"
    r = client.patch(f"/api/v1/projects/{pid}", json={"name": "Rung 2"},
                     headers=mut_headers(client))
    assert r.status_code == 200 and r.json()["slug"] == "rung-2"
    r = client.post(f"/api/v1/projects/{pid}/archive",
                    headers=mut_headers(client))
    assert r.json()["archived"] is True
    r = client.get("/api/v1/projects")
    assert r.json() == []  # archived excluded by default
    r = client.post(f"/api/v1/projects/{pid}/unarchive",
                    headers=mut_headers(client))
    assert r.json()["archived"] is False


def test_project_create_rejects_verified_field(client: TestClient):
    register_and_verify(client, "vrf@example.com")
    assert login(client, "vrf@example.com").status_code == 200
    r = client.post("/api/v1/projects",
                    json={"name": "Fake", "verified": True},
                    headers=mut_headers(client))
    assert r.status_code == 422


def test_project_create_bad_url_422(client: TestClient):
    register_and_verify(client, "url@example.com")
    assert login(client, "url@example.com").status_code == 200
    r = _create(client, live_url="not-a-url")
    assert r.status_code == 422


def test_project_ownership(client: TestClient):
    register_and_verify(client, "owner@example.com")
    assert login(client, "owner@example.com").status_code == 200
    pid = _create(client).json()["id"]
    # Second user, fresh client (separate cookie jar).
    with TestClient(client.app) as c2:
        register_and_verify(c2, "other@example.com")
        assert login(c2, "other@example.com").status_code == 200
        assert c2.get(f"/api/v1/projects/{pid}").status_code == 404
        assert c2.get("/api/v1/projects").json() == []


def test_project_slug_unique_per_user(client: TestClient):
    register_and_verify(client, "slug@example.com")
    assert login(client, "slug@example.com").status_code == 200
    assert _create(client, name="Same").json()["slug"] == "same"
    assert _create(client, name="Same").json()["slug"] == "same-2"


# ---------- refresh / logout ----------------------------------------------
def test_refresh_rotation_and_reuse_revokes_family(client: TestClient, db):
    register_and_verify(client, "ref@example.com")
    assert login(client, "ref@example.com").status_code == 200
    old_raw = client.cookies.get("dv_refresh")
    assert old_raw
    r = client.post("/api/v1/auth/refresh", headers=mut_headers(client))
    assert r.status_code == 200
    new_raw = client.cookies.get("dv_refresh")
    assert new_raw and new_raw != old_raw
    # Backdate the old token's revocation past the 60 s grace window,
    # then replay it: must be treated as theft -> whole family revoked.
    row = db.query(RefreshToken).filter_by(
        token_hash=sha256_hex(old_raw)).first()
    assert row is not None
    row.revoked_at = utcnow_naive() - timedelta(seconds=120)
    db.commit()
    client.cookies.set("dv_refresh", old_raw)
    r = client.post("/api/v1/auth/refresh", headers=mut_headers(client))
    assert r.status_code == 401
    # The replacement token is dead too (family revoked).
    client.cookies.set("dv_refresh", new_raw)
    r = client.post("/api/v1/auth/refresh", headers=mut_headers(client))
    assert r.status_code == 401


def test_logout_clears_session(client: TestClient):
    register_and_verify(client, "out@example.com")
    assert login(client, "out@example.com").status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 200
    r = client.post("/api/v1/auth/logout", headers=mut_headers(client))
    assert r.status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 401


def test_change_password_revokes_other_sessions(client: TestClient):
    register_and_verify(client, "chg@example.com")
    assert login(client, "chg@example.com").status_code == 200
    r = client.post("/api/v1/auth/change-password",
                    json={"current_password": PW,
                          "new_password": "new-password-456"},
                    headers=mut_headers(client))
    assert r.status_code == 200
    # The refresh token from before the change is now dead.
    r = client.post("/api/v1/auth/refresh", headers=mut_headers(client))
    assert r.status_code == 401
    # New password works.
    r = login(client, "chg@example.com", "new-password-456")
    assert r.status_code == 200


# ---------- forgot / reset --------------------------------------------------
def test_forgot_reset_flow(client: TestClient):
    register_and_verify(client, "rst@example.com")
    r = client.post("/api/v1/auth/forgot-password",
                    json={"email": "rst@example.com"},
                    headers=mut_headers(client))
    assert r.status_code == 200
    token = latest_reset_token("rst@example.com")
    r = client.post("/api/v1/auth/reset-password",
                    json={"token": token, "new_password": "reset-pass-789"},
                    headers=mut_headers(client))
    assert r.status_code == 200
    r = login(client, "rst@example.com", "reset-pass-789")
    assert r.status_code == 200
    # The token is single-use.
    r = client.post("/api/v1/auth/reset-password",
                    json={"token": token, "new_password": "reset-pass-789"},
                    headers=mut_headers(client))
    assert r.status_code == 400


# ---------- TOTP ------------------------------------------------------------
def _enable_totp(client: TestClient, email: str):
    h = mut_headers(client)
    r = client.post("/api/v1/auth/2fa/setup", json={"password": PW}, headers=h)
    assert r.status_code == 200, r.text
    secret = r.json()["secret"]
    code = pyotp.TOTP(secret).now()
    r = client.post("/api/v1/auth/2fa/enable", json={"code": code}, headers=h)
    assert r.status_code == 200, r.text
    return secret, r.json()["backup_codes"]


def test_totp_full_flow(client: TestClient):
    register_and_verify(client, "totp@example.com")
    assert login(client, "totp@example.com").status_code == 200
    secret, _codes = _enable_totp(client, "totp@example.com")
    # Fresh login now demands the second step.
    client.cookies.clear()
    r = login(client, "totp@example.com")
    assert r.status_code == 200
    assert r.json()["totp_required"] is True
    pre = r.json()["pre_token"]
    r = client.post("/api/v1/auth/2fa/verify",
                    json={"pre_token": pre, "code": "000000"},
                    headers=mut_headers(client))
    assert r.status_code == 401
    r = client.post("/api/v1/auth/2fa/verify",
                    json={"pre_token": pre,
                          "code": pyotp.TOTP(secret).now()},
                    headers=mut_headers(client))
    assert r.status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 200


def test_totp_backup_code_single_use(client: TestClient):
    register_and_verify(client, "bc@example.com")
    assert login(client, "bc@example.com").status_code == 200
    _secret, codes = _enable_totp(client, "bc@example.com")
    assert len(codes) == 10
    client.cookies.clear()
    r = login(client, "bc@example.com")
    pre = r.json()["pre_token"]
    r = client.post("/api/v1/auth/2fa/verify",
                    json={"pre_token": pre, "code": codes[0]},
                    headers=mut_headers(client))
    assert r.status_code == 200
    # Same backup code again: dead.
    client.cookies.clear()
    r = login(client, "bc@example.com")
    pre = r.json()["pre_token"]
    r = client.post("/api/v1/auth/2fa/verify",
                    json={"pre_token": pre, "code": codes[0]},
                    headers=mut_headers(client))
    assert r.status_code == 401
