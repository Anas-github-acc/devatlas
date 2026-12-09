"""Registration gate: production serves one owner; signup is closed
unless REGISTRATION_OPEN=1. The gate must refuse before any account
work happens, and reopening must restore the normal flow."""
from app import main as main_mod
from conftest import mut_headers


def test_register_refused_when_closed(client, monkeypatch):
    monkeypatch.setattr(main_mod, "REGISTRATION_OPEN", False)
    r = client.post("/api/v1/auth/register",
                    json={"email": "new@example.com",
                          "password": "gate-test-password-1"},
                    headers=mut_headers(client))
    assert r.status_code == 403, r.text
    assert r.json()["detail"] == "Registration is closed."


def test_register_open_when_enabled(client, monkeypatch):
    monkeypatch.setattr(main_mod, "REGISTRATION_OPEN", True)
    r = client.post("/api/v1/auth/register",
                    json={"email": "open@example.com",
                          "password": "gate-test-password-1"},
                    headers=mut_headers(client))
    assert r.status_code == 201, r.text
