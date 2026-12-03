"""Batch 1 tests: TestClient against a throwaway SQLite file.

Env is set BEFORE importing the app (config reads env at import).
Each test gets a fresh DB file (deleted before the client starts, so
the lifespan's `alembic upgrade head` builds a clean schema) and
fresh rate-limit buckets.
"""
import hashlib
import os
import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).parent.parent
TEST_DB = BACKEND_DIR / ".test.db"
OUTBOX = BACKEND_DIR / "dev_outbox.log"

os.environ["SECRET_KEY"] = "test-secret-key-for-batch1-tests-only-0123456789"
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"
os.environ["CORS_ORIGINS"] = "http://localhost:5173"
os.environ["FRONTEND_URL"] = "http://localhost:5173"
# Batch 2: no background poller loop inside TestClient.
os.environ["POLLER_ENABLED"] = "0"
os.environ.pop("RESEND_API_KEY", None)
os.environ.pop("MIGRATION_DATABASE_URL", None)

from app import ratelimit  # noqa: E402
from app.db import Base, SessionLocal  # noqa: E402
from app.main import app  # noqa: E402

ORIGIN = "http://localhost:5173"


@pytest.fixture(scope="session", autouse=True)
def _migrated_schema():
    """DB-only tests (the `db` fixture) never enter TestClient, so
    the lifespan migration never runs for them. Upgrade the test
    schema once per session so a new migration cannot leave the
    db-fixture tests querying columns that do not exist yet
    (Batch 4 hit exactly this)."""
    from alembic import command
    from alembic.config import Config

    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    command.upgrade(cfg, "head")
    yield


@pytest.fixture()
def client():
    # Windows holds the SQLite file open while the engine pool lives,
    # so the file cannot be deleted between tests. Instead: keep the
    # file, enter the client (lifespan runs `alembic upgrade head`,
    # a no-op when already at head), then wipe every row.
    ratelimit.reset()
    with TestClient(app) as c:
        with SessionLocal() as db:
            for table in reversed(Base.metadata.sorted_tables):
                db.execute(table.delete())
            db.commit()
        yield c


@pytest.fixture()
def db():
    # Wipe rows first: tests that use only `db` (no `client`) share
    # the file across the session, so without this the second
    # _make_user call hits the users.email UNIQUE constraint.
    session = SessionLocal()
    for table in reversed(Base.metadata.sorted_tables):
        session.execute(table.delete())
    session.commit()
    try:
        yield session
    finally:
        session.close()


def csrf_token(client: TestClient) -> str:
    return client.get("/api/v1/auth/csrf").json()["csrf_token"]


def mut_headers(client: TestClient) -> dict:
    """Headers every mutation needs: CSRF token + allowed Origin."""
    return {"X-CSRF-Token": csrf_token(client), "Origin": ORIGIN}


def latest_outbox_lines(email: str) -> list:
    if not OUTBOX.exists():
        return []
    return [ln for ln in OUTBOX.read_text(encoding="utf-8").splitlines()
            if email in ln]


def latest_code(email: str) -> str:
    """The 6-digit verification code from the dev outbox (last one)."""
    for ln in reversed(latest_outbox_lines(email)):
        m = re.findall(r"(\d{6})", ln)
        if m:
            return m[-1]
    raise AssertionError(f"no verification code in outbox for {email}")


def latest_reset_token(email: str) -> str:
    """The reset URL sits on its own line (the mail body has newlines),
    so it does not contain the email. Find the reset-mail header line
    for this email, then scan the lines that follow it for the token."""
    if not OUTBOX.exists():
        raise AssertionError("no outbox file")
    lines = OUTBOX.read_text(encoding="utf-8").splitlines()
    for i in range(len(lines) - 1, -1, -1):
        if email in lines[i] and "reset your password" in lines[i]:
            for ln in lines[i + 1:i + 4]:
                m = re.search(r"token=([A-Za-z0-9_\-]{20,})", ln)
                if m:
                    return m.group(1)
    raise AssertionError(f"no reset token in outbox for {email}")


def register_and_verify(client: TestClient, email: str,
                        password: str = "correct-horse-123") -> None:
    r = client.post("/api/v1/auth/register", json={"email": email,
                                                   "password": password},
                    headers=mut_headers(client))
    assert r.status_code == 201, r.text
    code = latest_code(email)
    r = client.post("/api/v1/auth/verify-email",
                    json={"email": email, "code": code},
                    headers=mut_headers(client))
    assert r.status_code == 200, r.text


def login(client: TestClient, email: str,
          password: str = "correct-horse-123"):
    """Logs in (verified user) and returns the response. The client's
    cookie jar then holds the session."""
    return client.post("/api/v1/auth/login",
                       json={"email": email, "password": password},
                       headers=mut_headers(client))


def sha256_hex(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()
