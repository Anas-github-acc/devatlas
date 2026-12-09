"""DevAtlas API — Batch 1: auth + project registry.

Security model (same full method as Rung, adapted):
- HttpOnly cookies (dv_*) + CSRF double-submit + Origin check on every
  mutation (middleware covers all /api/v1 mutations automatically).
- Security headers + 1 MiB body cap (middleware).
- Argon2id passwords, 15-min access JWT, rotating refresh tokens with
  reuse → revoke-family + 60 s grace.
- Email verification enforced; no enumeration oracle anywhere (identical
  responses + dummy Argon2 work on the miss paths).
- Rate limits on every sensitive endpoint.
"""
import hashlib
import hmac
import json
import math
import os
import re
import secrets
import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator
from sqlalchemy import text
from sqlalchemy.orm import Session

from . import (activity, audit, incidents, integrations, local_agent,
               mailer, poller, ratelimit, totp)
from .auth import (
    ACCESS_COOKIE,
    CSRF_COOKIE,
    REFRESH_COOKIE,
    clear_auth_cookies,
    create_access_token,
    create_totp_pending_token,
    decode_totp_pending_token,
    get_current_user,
    hash_password,
    issue_tokens,
    new_csrf_token,
    refresh_tokens,
    revoke_all_refresh_tokens,
    revoke_refresh_token,
    set_auth_cookies,
    set_csrf_cookie,
    set_session_marker,
    verify_password,
    verify_password_dummy,
)
from .config import (
    CORS_ORIGINS,
    EMAIL_CODE_EXPIRE_MINUTES,
    EMAIL_CODE_LENGTH,
    EMAIL_CODE_MAX_ATTEMPTS,
    FRONTEND_URL,
    IS_PROD,
    MAX_BODY_BYTES,
    MIN_PASSWORD_LENGTH,
    POLLER_ENABLED,
    REGISTRATION_OPEN,
    RESEND_API_KEY,
    RESET_TOKEN_EXPIRE_MINUTES,
)
from .db import Base, SessionLocal, engine, get_db
from .localtime import utcnow_naive
from .models import (
    PROJECT_TIERS,
    PROJECT_TYPES,
    BackupCode,
    Check,
    EmailVerification,
    Incident,
    LocalAgent,
    LocalService,
    PasswordResetToken,
    Project,
    RefreshToken,
    TotpSecret,
    User,
)

V1 = "/api/v1"
_REGISTER_MESSAGE = "Check your email for the 6-digit code."


# ---------- lifespan: run migrations on startup ---------------------------
@asynccontextmanager
async def lifespan(app: FastAPI):
    # Apply pending migrations before serving (same pattern as Rung).
    # A stale schema must never serve traffic.
    try:
        from alembic import command
        from alembic.config import Config

        backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        cfg = Config(os.path.join(backend_dir, "alembic.ini"))
        cfg.set_main_option("script_location",
                            os.path.join(backend_dir, "alembic"))
        command.upgrade(cfg, "head")
    except Exception as exc:  # noqa: BLE001 — startup must not hide this
        audit.log("app.migration_failed", detail=str(exc)[:200])
        raise
    # Batch 2: in-process status-engine loop. Tests set
    # POLLER_ENABLED=0 so no background task runs in TestClient.
    if POLLER_ENABLED:
        poller.start_poller()
    try:
        yield
    finally:
        poller.stop_poller()


# Interactive API docs are public by default. Disable them outside local
# dev so the full API surface is not advertised.
_docs_kwargs = {} if not IS_PROD else {
    "docs_url": None, "redoc_url": None, "openapi_url": None}
app = FastAPI(title="DevAtlas API", version="1.0.0", lifespan=lifespan,
              **_docs_kwargs)
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True, allow_methods=["*"], allow_headers=["*"],
)


# ---------- security headers + body size limit ---------------------------
@app.middleware("http")
async def _security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Frame-Options"] = "DENY"  # no clickjacking
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin-allow-popups"
    response.headers["Permissions-Policy"] = (
        "camera=(), microphone=(), geolocation=()")
    # HSTS (browsers ignore this on plain-HTTP dev). The CSP is the full
    # companion set in production (the API returns JSON, so
    # script-src 'self' is safe here). Dev keeps frame-ancestors only —
    # /docs loads CDN scripts and would break under script-src 'self'.
    response.headers["Strict-Transport-Security"] = (
        "max-age=63072000; includeSubDomains")
    response.headers["Content-Security-Policy"] = (
        "script-src 'self'; object-src 'none'; base-uri 'none'; "
        "frame-ancestors 'none'") if IS_PROD else "frame-ancestors 'none'"
    return response


class _BodySizeLimitMiddleware:
    """Enforces MAX_BODY_BYTES on the body actually read — including
    chunked transfer encoding, which has no Content-Length. Buffers the
    body (bounded by the cap), answers 413 before the app ever runs
    when it is over the cap, and replays the buffered body downstream.
    No endpoint streams request bodies (JSON API only), so buffering
    is safe."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = {k.decode("latin-1").lower(): v.decode("latin-1")
                   for k, v in scope.get("headers", [])}
        declared = 0
        if "content-length" in headers:
            try:
                declared = int(headers["content-length"])
            except ValueError:
                declared = 0
        if declared > MAX_BODY_BYTES:
            response = JSONResponse({"detail": "Request body too large"},
                                    status_code=413)
            await response(scope, receive, send)
            return
        messages = []
        total = 0
        while True:
            message = await receive()
            messages.append(message)
            if message["type"] == "http.request":
                total += len(message.get("body", b""))
                if total > MAX_BODY_BYTES:
                    response = JSONResponse(
                        {"detail": "Request body too large"}, status_code=413)
                    await response(scope, receive, send)
                    return
            if message["type"] != "http.request" or not message.get(
                    "more_body", False):
                break
        it = iter(messages)

        async def replay():
            try:
                return next(it)
            except StopIteration:
                return await receive()

        await self.app(scope, replay, send)


app.add_middleware(_BodySizeLimitMiddleware)


# ---------- CSRF protection ------------------------------------------------
# A middleware (not a per-endpoint dependency) covers every mutation
# automatically, and a future mutation cannot forget the check. It only
# reads headers + cookies (never the body), and returns a JSONResponse
# 403 directly: an http middleware cannot raise HTTPException into a
# response.
def _csrf_failure(request: Request) -> str | None:
    """Returns a 403 detail string if the mutation fails CSRF, else
    None. One detail for every failure so a probe learns nothing about
    which gate tripped."""
    # (1) Double-submit: X-CSRF-Token must equal the dv_csrf cookie.
    header = request.headers.get("x-csrf-token")
    cookie = request.cookies.get(CSRF_COOKIE)
    if not header or not cookie or not hmac.compare_digest(header, cookie):
        return "csrf_check_failed"
    # (2) Origin: the Origin header (or Referer if Origin is absent)
    # must be in the exact CORS allowlist; both absent -> reject.
    # Browsers always send Origin on a fetch POST; page JS cannot
    # spoof it (forbidden header). SameSite is NOT a layer here: prod
    # cookies are SameSite=None, which by definition sends them
    # cross-site.
    origin = request.headers.get("origin")
    if origin is None:
        referer = request.headers.get("referer")
        if referer and "://" in referer:
            origin = referer.split("://", 1)[0] + "://" + \
                referer.split("://", 1)[1].split("/")[0]
    if origin is None or origin not in CORS_ORIGINS:
        return "csrf_check_failed"
    return None


@app.middleware("http")
async def _csrf_protect(request: Request, call_next):
    # Batch 7 exception: the local-agent report endpoint
    # authenticates with a bearer token header, not cookies, so
    # there is no ambient authority for a cross-site request to
    # ride on — CSRF does not apply. The token check inside the
    # endpoint is the gate. Every cookie-authenticated mutation
    # stays covered.
    if request.url.path == f"{V1}/agent/report":
        return await call_next(request)
    if (request.method in ("POST", "PUT", "PATCH", "DELETE")
            and request.url.path.startswith("/api/v1")):
        detail = _csrf_failure(request)
        if detail is not None:
            return JSONResponse({"detail": detail}, status_code=403)
    return await call_next(request)


# ---------- helpers --------------------------------------------------------
def _client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _hash_code(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _issue_email_code(db: Session, user: User) -> bool:
    """Creates a fresh 6-digit code (old unused rows die first, so
    exactly one live code exists) and sends it. Returns True if sent
    (the dev outbox counts as sent)."""
    db.query(EmailVerification).filter(
        EmailVerification.user_id == user.id,
        EmailVerification.used_at.is_(None)).delete()
    code = "".join(secrets.choice("0123456789")
                   for _ in range(EMAIL_CODE_LENGTH))
    db.add(EmailVerification(
        user_id=user.id, email=user.email, code_hash=_hash_code(code),
        expires_at=utcnow_naive() + timedelta(
            minutes=EMAIL_CODE_EXPIRE_MINUTES),
    ))
    db.commit()
    return mailer.send_verification_code(user.email, code)


def _record_mail_failure(email: str, kind: str) -> None:
    audit.log("mail.failed", email=email, detail=kind)


def _auth_out(response: Response, db: Session, user: User,
              rotate_csrf: bool = True) -> dict:
    """Issues tokens + cookies and returns the AuthOut body. CSRF is
    rotated on login/verify (not on refresh)."""
    tokens = issue_tokens(db, user.id)
    csrf = new_csrf_token() if rotate_csrf else None
    set_auth_cookies(response, tokens["access_token"],
                     tokens["refresh_token"], csrf)
    return {"email": user.email, "csrf_token": csrf}


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug or "project"


def _unique_slug(db: Session, user_id: int, base: str) -> str:
    slug = base
    n = 2
    while db.query(Project).filter_by(user_id=user_id, slug=slug).first():
        slug = f"{base}-{n}"
        n += 1
    return slug


def _get_project_or_404(db: Session, user_id: int, project_id: int) -> Project:
    project = db.query(Project).filter_by(id=project_id,
                                          user_id=user_id).first()
    if project is None:
        raise HTTPException(404, "Project not found")
    return project


def _project_out(p: Project) -> dict:
    return {
        "id": p.id, "name": p.name, "slug": p.slug,
        "description": p.description, "type": p.type,
        "live_url": p.live_url, "health_url": p.health_url,
        "repo_url": p.repo_url, "host": p.host,
        "host_dashboard_url": p.host_dashboard_url,
        "logs_url": p.logs_url, "db_console_url": p.db_console_url,
        "check_interval_minutes": p.check_interval_minutes,
        "tier": p.tier, "verified": p.verified,
        "verified_note": p.verified_note, "archived": p.archived,
        "local_only": p.local_only,
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "updated_at": p.updated_at.isoformat() if p.updated_at else None,
    }


# ---------- schemas --------------------------------------------------------
# Every string input is length-bounded so no endpoint accepts an
# unbounded body. EmailStr already validates the format.
class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=128)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class VerifyEmailIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6)


class ResendCodeIn(BaseModel):
    email: EmailStr


class ForgotPasswordIn(BaseModel):
    email: EmailStr


class ResetPasswordIn(BaseModel):
    token: str = Field(min_length=1, max_length=2048)
    new_password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=128)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=128)


class TotpVerifyIn(BaseModel):
    pre_token: str = Field(min_length=1, max_length=2048)
    code: str = Field(min_length=6, max_length=12)


class TotpEnableIn(BaseModel):
    code: str = Field(min_length=6, max_length=12)


class PasswordIn(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class MonitoringSettingsIn(BaseModel):
    """Batch 8 flap-damping settings. confirm_checks is bounded:
    1 behaves like damping off, 5 is the slowest reasonable
    confirmation (5 x 2 min intervals = 10 min to flip)."""

    flap_damping_enabled: bool
    flap_confirm_checks: int = Field(ge=1, le=5)


class AuthOut(BaseModel):
    email: EmailStr
    csrf_token: str | None = None


def _http_url(v: str | None) -> str | None:
    if v is None:
        return None
    v = v.strip()
    if not (v.startswith("http://") or v.startswith("https://")):
        raise ValueError("URL must start with http:// or https://")
    return v


class ProjectIn(BaseModel):
    model_config = ConfigDict(extra="forbid")  # verified/archived are
    # server-determined and must never be settable through the API.

    name: str = Field(min_length=1, max_length=100)
    description: str = Field(default="", max_length=2000)
    type: str = Field(default="website")
    live_url: str | None = Field(default=None, max_length=2048)
    health_url: str | None = Field(default=None, max_length=2048)
    repo_url: str | None = Field(default=None, max_length=2048)
    host_dashboard_url: str | None = Field(default=None, max_length=2048)
    logs_url: str | None = Field(default=None, max_length=2048)
    db_console_url: str | None = Field(default=None, max_length=2048)
    host: str | None = Field(default=None, max_length=200)
    check_interval_minutes: int = Field(default=5, ge=1, le=60)
    tier: str = Field(default="free")

    @field_validator("type")
    @classmethod
    def _check_type(cls, v: str) -> str:
        if v not in PROJECT_TYPES:
            raise ValueError(f"type must be one of {', '.join(PROJECT_TYPES)}")
        return v

    @field_validator("tier")
    @classmethod
    def _check_tier(cls, v: str) -> str:
        if v not in PROJECT_TIERS:
            raise ValueError(f"tier must be one of {', '.join(PROJECT_TIERS)}")
        return v

    @field_validator("live_url", "health_url", "repo_url",
                     "host_dashboard_url", "logs_url", "db_console_url")
    @classmethod
    def _check_url(cls, v: str | None) -> str | None:
        return _http_url(v)


class ProjectPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=2000)
    type: str | None = Field(default=None)
    live_url: str | None = Field(default=None, max_length=2048)
    health_url: str | None = Field(default=None, max_length=2048)
    repo_url: str | None = Field(default=None, max_length=2048)
    host_dashboard_url: str | None = Field(default=None, max_length=2048)
    logs_url: str | None = Field(default=None, max_length=2048)
    db_console_url: str | None = Field(default=None, max_length=2048)
    host: str | None = Field(default=None, max_length=200)
    check_interval_minutes: int | None = Field(default=None, ge=1, le=60)
    tier: str | None = Field(default=None)

    @field_validator("type")
    @classmethod
    def _check_type(cls, v: str | None) -> str | None:
        if v is not None and v not in PROJECT_TYPES:
            raise ValueError(f"type must be one of {', '.join(PROJECT_TYPES)}")
        return v

    @field_validator("tier")
    @classmethod
    def _check_tier(cls, v: str | None) -> str | None:
        if v is not None and v not in PROJECT_TIERS:
            raise ValueError(f"tier must be one of {', '.join(PROJECT_TIERS)}")
        return v

    @field_validator("live_url", "health_url", "repo_url",
                     "host_dashboard_url", "logs_url", "db_console_url")
    @classmethod
    def _check_url(cls, v: str | None) -> str | None:
        return _http_url(v)


# ---------- root + health --------------------------------------------------
@app.get("/")
def root():
    return {"service": "devatlas", "version": "1.0.0"}


@app.get(f"{V1}/health")
def health():
    """DB-backed health: SELECT 1 + the alembic version. A 200 here
    means the app can actually serve, not just that the process is up."""
    try:
        with SessionLocal() as db:
            db.execute(text("SELECT 1"))
            row = db.execute(
                text("SELECT version_num FROM alembic_version")
            ).first()
            alembic_version = row[0] if row else None
        db_ok = True
    except Exception as exc:  # noqa: BLE001 — health must report, not crash
        audit.log("health.db_failed", detail=str(exc)[:200])
        db_ok = False
        alembic_version = None
    return {
        "status": "ok" if db_ok else "degraded",
        "service": "devatlas",
        "db": "ok" if db_ok else "error",
        "alembic": alembic_version,
        "mail": {"configured": bool(RESEND_API_KEY)},
    }


# ---------- auth -----------------------------------------------------------
@app.get(f"{V1}/auth/csrf")
def get_csrf(request: Request, response: Response):
    """Issues the CSRF token. Idempotent: if a dv_csrf cookie is
    already present, its value is returned (no rotation)."""
    token = request.cookies.get(CSRF_COOKIE) or new_csrf_token()
    set_csrf_cookie(response, token)
    return {"csrf_token": token}


@app.get(f"{V1}/auth/cookie-probe")
def cookie_probe(request: Request):
    """Lets the frontend detect a browser that blocks cookies: after
    login, if the access cookie does not come back, the session did
    not stick."""
    return {"cookies_ok": ACCESS_COOKIE in request.cookies}


@app.post(f"{V1}/auth/register", status_code=status.HTTP_201_CREATED)
def register(body: RegisterIn, request: Request, db: Session = Depends(get_db)):
    """Creates an UNVERIFIED account and emails a 6-digit code. The
    response is identical whether the email is new, already registered
    and unverified (a fresh code is sent), or already registered and
    verified — no account enumeration. No tokens are issued until the
    code is verified. Rate-limited per email (1/min, 5/hour) and per
    IP (10 registrations/hour)."""
    if not REGISTRATION_OPEN:
        raise HTTPException(403, "Registration is closed.")
    ratelimit.check_endpoint_allowed("auth/register", _client_ip(request))
    ratelimit.check_resend_allowed(body.email)
    ratelimit.record_resend(body.email)
    existing = db.query(User).filter_by(email=body.email).first()
    if existing is not None:
        if not existing.email_verified:
            _issue_email_code(db, existing)
        else:
            # Burn the same Argon2 time as the new-account path so
            # both paths cost the same (no timing oracle).
            verify_password_dummy(body.password)
        return {"email": body.email, "verification_required": True,
                "message": _REGISTER_MESSAGE}
    user = User(email=body.email, password_hash=hash_password(body.password))
    db.add(user)
    db.commit()
    sent = _issue_email_code(db, user)
    if not sent and RESEND_API_KEY:
        # Production mailer failed: the account exists but the user has
        # no code — say so plainly instead of stranding them.
        _record_mail_failure(body.email, "verification-code")
        raise HTTPException(
            503, "Could not send the verification email — try again")
    return {"email": body.email, "verification_required": True,
            "message": _REGISTER_MESSAGE}


@app.post(f"{V1}/auth/verify-email", response_model=AuthOut)
def verify_email(body: VerifyEmailIn, response: Response, db: Session = Depends(get_db)):
    """Checks the 6-digit signup code. Wrong codes, expired codes and
    unknown emails all give the same generic 400 (no enumeration)."""
    user = db.query(User).filter_by(email=body.email).first()
    if user is None:
        raise HTTPException(400, "Invalid or expired code")
    row = (db.query(EmailVerification)
           .filter_by(user_id=user.id, used_at=None)
           .order_by(EmailVerification.created_at.desc()).first())
    if row is None or row.expires_at < utcnow_naive():
        raise HTTPException(400, "Invalid or expired code")
    if row.attempts >= EMAIL_CODE_MAX_ATTEMPTS:
        row.used_at = utcnow_naive()
        db.commit()
        raise HTTPException(400, "Too many wrong attempts — request a new code")
    if not hmac.compare_digest(row.code_hash, _hash_code(body.code)):
        row.attempts += 1
        db.commit()
        raise HTTPException(400, "Invalid or expired code")
    row.used_at = utcnow_naive()
    user.email_verified = True
    db.commit()
    return _auth_out(response, db, user)


@app.post(f"{V1}/auth/resend-code")
def resend_code(body: ResendCodeIn, db: Session = Depends(get_db)):
    """Re-sends the signup code. The response and the rate limit are
    the same for existing and unknown emails — no enumeration."""
    ratelimit.check_resend_allowed(body.email)
    user = db.query(User).filter_by(email=body.email).first()
    if user is not None and not user.email_verified:
        _issue_email_code(db, user)
    ratelimit.record_resend(body.email)
    return {"ok": True, "message": _REGISTER_MESSAGE}


def _issue_reset_token(db: Session, user: User, send_fn=None) -> bool:
    """Creates a single-use reset token row and mails the link.
    Returns True if it was sent — the dev outbox counts as sent.
    The old token stays valid until the new one is actually sent;
    old rows are only deleted AFTER a successful send."""
    raw = secrets.token_urlsafe(32)
    row = PasswordResetToken(
        user_id=user.id, token_hash=_hash_code(raw),
        expires_at=utcnow_naive() + timedelta(
            minutes=RESET_TOKEN_EXPIRE_MINUTES),
    )
    db.add(row)
    db.commit()
    reset_url = f"{FRONTEND_URL}/auth/reset?token={raw}"
    send = send_fn or mailer.send_password_reset
    sent = send(user.email, reset_url)
    if sent:
        db.query(PasswordResetToken).filter(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.id != row.id,
            PasswordResetToken.used_at.is_(None)).delete()
    else:
        db.delete(row)
    db.commit()
    return sent


@app.post(f"{V1}/auth/forgot-password")
def forgot_password(body: ForgotPasswordIn, request: Request,
                    db: Session = Depends(get_db)):
    """Starts a password reset. The response is identical whether the
    email exists or not — no account enumeration. Rate-limited per
    email (1/min, 5/hour). The reset link is single-use, 30 minutes."""
    ratelimit.check_forgot_allowed(body.email)
    ratelimit.record_forgot(body.email)
    user = db.query(User).filter_by(email=body.email).first()
    if user is not None:
        if not _issue_reset_token(db, user):
            _record_mail_failure(body.email, "forgot-password")
    return {"ok": True,
            "message": "If an account exists for this email, a reset link was sent."}


@app.post(f"{V1}/auth/reset-password")
def reset_password(body: ResetPasswordIn, request: Request, db: Session = Depends(get_db)):
    """Completes a password reset. Every failure is the same generic
    400 — the token is never confirmed to exist. On success the token
    is consumed and ALL refresh tokens are revoked, so every other
    session is signed out."""
    ip = _client_ip(request)
    ratelimit.check_reset_attempt_allowed(ip)
    ratelimit.record_reset_attempt(ip)
    row = db.query(PasswordResetToken).filter_by(
        token_hash=_hash_code(body.token)).first()
    if row is None or row.used_at is not None or row.expires_at < utcnow_naive():
        raise HTTPException(400, "Invalid or expired reset link")
    user = db.get(User, row.user_id)
    if user is None:
        raise HTTPException(400, "Invalid or expired reset link")
    row.used_at = utcnow_naive()
    user.password_hash = hash_password(body.new_password)
    db.commit()
    revoke_all_refresh_tokens(db, user.id)
    return {"ok": True, "message": "Password reset — sign in with your new password"}


@app.post(f"{V1}/auth/change-password")
def change_password(body: ChangePasswordIn, user: User = Depends(get_current_user),
                    db: Session = Depends(get_db)):
    """Rotates the password for a signed-in user. The current password
    must match; all other sessions are signed out (refresh family
    revoked)."""
    if not verify_password(body.current_password, user.password_hash):
        raise HTTPException(401, "Current password is wrong")
    user.password_hash = hash_password(body.new_password)
    db.commit()
    revoke_all_refresh_tokens(db, user.id)
    return {"ok": True, "message": "Password changed — sign in again on other devices"}


@app.post(f"{V1}/auth/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    """Password step. Returns AuthOut — or {totp_required, pre_token}
    when 2FA is on, or 403 when the signup code was never verified.
    Wrong email and wrong password give the same 401 after the same
    Argon2 work (no oracle); 5 failures in 15 minutes from one
    (account, IP) pair lock that pair for 15 minutes."""
    ip = _client_ip(request)
    ratelimit.check_login_allowed(ip, body.email)
    user = db.query(User).filter_by(email=body.email).first()
    if user is None or not verify_password(body.password, user.password_hash):
        if user is None:
            verify_password_dummy(body.password)  # same cost, no oracle
        ratelimit.record_login_failure(ip, body.email)
        raise HTTPException(401, "Wrong email or password")
    ratelimit.record_login_success(body.email)
    if not user.email_verified:
        raise HTTPException(
            403, "Email not verified — enter the code sent to your inbox")
    if user.totp_enabled:
        return {"totp_required": True,
                "pre_token": create_totp_pending_token(user.id),
                "email": user.email}
    return _auth_out(response, db, user)


@app.post(f"{V1}/auth/2fa/verify", response_model=AuthOut)
def totp_verify(body: TotpVerifyIn, response: Response, db: Session = Depends(get_db)):
    """Second step of a 2FA login. Accepts a 6-digit authenticator
    code or an 8-character backup code (single use)."""
    user_id = decode_totp_pending_token(body.pre_token)
    if user_id is None:
        raise HTTPException(401, "Login session expired — sign in again")
    user = db.get(User, user_id)
    if user is None or not user.totp_enabled:
        raise HTTPException(401, "Login session expired — sign in again")
    ratelimit.check_totp_allowed(user.id)
    code = body.code.strip().replace(" ", "").replace("-", "")
    ok = False
    row = db.query(TotpSecret).filter_by(user_id=user.id).first()
    if row is not None:
        secret = totp.decrypt_secret(row.secret_encrypted)
        if secret is not None and totp.verify_code(secret, code):
            ok = True
    if not ok and len(code) == 8:
        # Backup code: single use, then marked.
        for bc in db.query(BackupCode).filter_by(
                user_id=user.id, used_at=None).all():
            if totp.backup_code_matches(code, bc.code_hash):
                bc.used_at = utcnow_naive()
                db.commit()
                ok = True
                break
    if not ok:
        ratelimit.record_totp_failure(user.id)
        raise HTTPException(401, "Wrong code")
    ratelimit.record_totp_success(user.id)
    return _auth_out(response, db, user)


@app.post(f"{V1}/auth/refresh", response_model=AuthOut)
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    """Rotates the refresh token. The CSRF token is NOT rotated here."""
    raw = request.cookies.get(REFRESH_COOKIE)
    if not raw:
        raise HTTPException(401, "Missing refresh token")
    result = refresh_tokens(db, raw)
    if result is None:
        raise HTTPException(401, "Invalid refresh token")
    tokens, _user_id = result
    set_auth_cookies(response, tokens["access_token"],
                     tokens["refresh_token"], None)
    user = db.get(User, _user_id)
    return {"email": user.email if user else "", "csrf_token": None}


@app.post(f"{V1}/auth/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    """Revokes this refresh token and clears all auth cookies."""
    raw = request.cookies.get(REFRESH_COOKIE)
    if raw:
        revoke_refresh_token(db, raw)
    clear_auth_cookies(response)
    return {"ok": True}


@app.post(f"{V1}/auth/logout-all")
def logout_all(response: Response, user: User = Depends(get_current_user),
               db: Session = Depends(get_db)):
    """Revokes every refresh token of the user and clears cookies."""
    revoke_all_refresh_tokens(db, user.id)
    clear_auth_cookies(response)
    return {"ok": True}


@app.get(f"{V1}/auth/2fa/status")
def totp_status(user: User = Depends(get_current_user)):
    return {"totp_enabled": user.totp_enabled}


@app.post(f"{V1}/auth/2fa/setup")
def totp_setup(body: PasswordIn, user: User = Depends(get_current_user),
               db: Session = Depends(get_db)):
    """Starts 2FA setup: verifies the password, stores a fresh
    encrypted secret (replacing any unfinished setup), and returns the
    provisioning URI + secret (shown once — the frontend renders the
    QR code). 2FA is NOT enabled until /2fa/enable verifies a code."""
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(401, "Wrong password")
    secret = totp.generate_secret()
    row = db.query(TotpSecret).filter_by(user_id=user.id).first()
    if row is None:
        row = TotpSecret(user_id=user.id,
                         secret_encrypted=totp.encrypt_secret(secret))
        db.add(row)
    else:
        row.secret_encrypted = totp.encrypt_secret(secret)
    db.commit()
    return {"provisioning_uri": totp.provisioning_uri(secret, user.email),
            "secret": secret}


@app.post(f"{V1}/auth/2fa/enable")
def totp_enable(body: TotpEnableIn, user: User = Depends(get_current_user),
                db: Session = Depends(get_db)):
    """Enables 2FA after verifying a code against the stored secret.
    Returns the backup codes (shown once)."""
    row = db.query(TotpSecret).filter_by(user_id=user.id).first()
    if row is None:
        raise HTTPException(400, "Set up 2FA first")
    secret = totp.decrypt_secret(row.secret_encrypted)
    if secret is None or not totp.verify_code(secret, body.code):
        raise HTTPException(401, "Wrong code")
    user.totp_enabled = True
    codes = totp.new_backup_codes()
    db.query(BackupCode).filter_by(user_id=user.id).delete()
    for code in codes:
        db.add(BackupCode(user_id=user.id,
                          code_hash=totp.hash_backup_code(code)))
    db.commit()
    return {"ok": True, "backup_codes": codes}


@app.post(f"{V1}/auth/2fa/disable")
def totp_disable(body: PasswordIn, user: User = Depends(get_current_user),
                 db: Session = Depends(get_db)):
    """Disables 2FA: verifies the password, deletes the secret and all
    backup codes."""
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(401, "Wrong password")
    db.query(TotpSecret).filter_by(user_id=user.id).delete()
    db.query(BackupCode).filter_by(user_id=user.id).delete()
    user.totp_enabled = False
    db.commit()
    return {"ok": True}


@app.post(f"{V1}/auth/2fa/backup-codes")
def totp_regenerate_codes(body: PasswordIn, user: User = Depends(get_current_user),
                          db: Session = Depends(get_db)):
    """Regenerates backup codes (old ones die). Password required."""
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(401, "Wrong password")
    if not user.totp_enabled:
        raise HTTPException(400, "2FA is not enabled")
    codes = totp.new_backup_codes()
    db.query(BackupCode).filter_by(user_id=user.id).delete()
    for code in codes:
        db.add(BackupCode(user_id=user.id,
                          code_hash=totp.hash_backup_code(code)))
    db.commit()
    return {"ok": True, "backup_codes": codes}


@app.get(f"{V1}/auth/me")
def me(response: Response, user: User = Depends(get_current_user),
       db: Session = Depends(get_db)):
    """Current user. A successful call plants the readable session
    marker, so a session created before the marker existed still gets
    one on its next call."""
    set_session_marker(response)
    return {"email": user.email, "totp_enabled": user.totp_enabled,
            "email_verified": user.email_verified}


# ---------- monitoring settings (Batch 8) ---------------------------------
@app.get(f"{V1}/settings/monitoring")
def get_monitoring_settings(user: User = Depends(get_current_user)):
    return {"flap_damping_enabled": user.flap_damping_enabled,
            "flap_confirm_checks": user.flap_confirm_checks}


@app.put(f"{V1}/settings/monitoring")
def put_monitoring_settings(body: MonitoringSettingsIn,
                            user: User = Depends(get_current_user),
                            db: Session = Depends(get_db)):
    """Flap-damping is opt-in: enabling it changes how badges,
    buckets and Activity transitions are derived (confirmed group
    instead of latest check). Incidents are unaffected — they were
    already run-based. The change is audit-logged."""
    ratelimit.check_endpoint_allowed("settings/monitoring", str(user.id))
    user.flap_damping_enabled = body.flap_damping_enabled
    user.flap_confirm_checks = body.flap_confirm_checks
    db.commit()
    audit.log("settings.monitoring_updated",
              detail=(f"user={user.id} enabled={body.flap_damping_enabled} "
                      f"confirm={body.flap_confirm_checks}"))
    return {"flap_damping_enabled": user.flap_damping_enabled,
            "flap_confirm_checks": user.flap_confirm_checks}


# ---------- projects -------------------------------------------------------
@app.get(f"{V1}/projects")
def list_projects(include_archived: bool = False,
                  user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    """Lists the caller's projects (newest first). Archived projects
    are excluded unless ?include_archived=true."""
    q = db.query(Project).filter_by(user_id=user.id)
    if not include_archived:
        q = q.filter_by(archived=False)
    rows = q.order_by(Project.created_at.desc(), Project.id.desc()).all()
    return [_project_out(p) for p in rows]


@app.get(f"{V1}/projects/overview")
def projects_overview(user: User = Depends(get_current_user),
                      db: Session = Depends(get_db)):
    """One call for the Overview page (Batch 3): every non-archived
    project with its latest check, 24 h uptime and consecutive
    failures, plus summary counts. All data comes from the Batch 2
    poller tables — never mocked. A project with no check yet
    reports latest_check None (honest empty state). Registered
    before the /{project_id} routes so "overview" is never read
    as a project id."""
    projects = (db.query(Project)
                .filter_by(user_id=user.id, archived=False)
                .order_by(Project.created_at.desc(), Project.id.desc())
                .all())
    items = []
    summary = {"total": 0, "live": 0, "warning": 0, "down": 0,
               "unverified": 0, "no_live_url": 0, "local_only": 0,
               "laptop_off": 0}
    for p in projects:
        latest = poller.latest_check(db, p.id)
        check_url = poller.check_url_for(p)
        # Batch 8: with flap-damping on, buckets follow the
        # CONFIRMED group (a group must persist N checks) instead
        # of the single latest check. Off = latest check, exactly
        # as before. confirmed is also returned so the UI badge
        # can agree with the bucket.
        confirmed = (
            activity.confirmed_group(db, p.id, user.flap_confirm_checks)
            if user.flap_damping_enabled else None)
        effective_result = (
            {"ok": "up", "slow": "slow", "down": "down"}[confirmed]
            if confirmed else (latest.result if latest else None))
        # Batch 7: an agent-monitored project buckets by its
        # agent's freshness first — a silent agent is "laptop
        # off" (grey), never down, whatever the last check said.
        local = local_agent.local_info(db, p)
        local_bucket = local_agent.local_bucket(local, effective_result)
        if local_bucket is not None:
            bucket = local_bucket
        elif p.local_only:
            # Runs on the laptop only: never polled, never "down"
            # — old failed rows (if any) must not bucket it.
            bucket = "local_only"
        elif check_url is None:
            # No URL to probe at all: "Unverified" was the wrong
            # word for these — they were never checkable.
            bucket = "no_live_url"
        elif latest is None:
            bucket = "unverified"
        elif effective_result == "up":
            bucket = "live"
        elif effective_result in ("slow", "cold-start"):
            bucket = "warning"
        elif effective_result == "down":
            bucket = "down"
        else:  # not_checked
            bucket = "unverified"
        summary[bucket] += 1
        summary["total"] += 1
        items.append({
            "project": _project_out(p),
            "latest_check": _check_out(latest) if latest else None,
            "uptime_24h": poller.uptime(db, p.id, 24),
            "consecutive_failures": poller.consecutive_failures(db, p.id),
            "check_url": check_url,
            "local": local,
            "confirmed_group": confirmed,
        })
    # The slow threshold the poller classifies by, so the UI can
    # show it ("Slow > 2 s") instead of hiding the definition.
    return {"projects": items, "summary": summary,
            "slow_threshold_ms": poller.SLOW_MS}


@app.post(f"{V1}/projects", status_code=status.HTTP_201_CREATED)
def create_project(body: ProjectIn, user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    """Creates a project. `verified` is server-determined and is never
    accepted from the client (extra fields are rejected by the schema)
    — a new project always starts unverified until a real probe
    confirms its URL."""
    ratelimit.check_endpoint_allowed("projects/create", str(user.id))
    slug = _unique_slug(db, user.id, _slugify(body.name))
    project = Project(
        user_id=user.id, name=body.name, slug=slug,
        description=body.description, type=body.type,
        live_url=body.live_url, health_url=body.health_url,
        repo_url=body.repo_url, host=body.host,
        host_dashboard_url=body.host_dashboard_url,
        logs_url=body.logs_url, db_console_url=body.db_console_url,
        check_interval_minutes=body.check_interval_minutes,
        tier=body.tier, verified=False, verified_note=None,
        archived=False,
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    return _project_out(project)


@app.get(f"{V1}/projects/{{project_id}}")
def get_project(project_id: int, user: User = Depends(get_current_user),
                db: Session = Depends(get_db)):
    return _project_out(_get_project_or_404(db, user.id, project_id))


@app.patch(f"{V1}/projects/{{project_id}}")
def update_project(project_id: int, body: ProjectPatch,
                   user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    """Updates a project. `verified` / `archived` cannot be set here —
    archive has its own endpoints; verified is set only by a probe."""
    ratelimit.check_endpoint_allowed("projects/update", str(user.id))
    project = _get_project_or_404(db, user.id, project_id)
    data = body.model_dump(exclude_unset=True)
    if "name" in data and data["name"] != project.name:
        project.slug = _unique_slug(db, user.id, _slugify(data["name"]))
    for field, value in data.items():
        setattr(project, field, value)
    db.commit()
    db.refresh(project)
    return _project_out(project)


@app.post(f"{V1}/projects/{{project_id}}/archive")
def archive_project(project_id: int, user: User = Depends(get_current_user),
                    db: Session = Depends(get_db)):
    """Soft delete: the project is archived, never hard-deleted."""
    project = _get_project_or_404(db, user.id, project_id)
    project.archived = True
    db.commit()
    return _project_out(project)


@app.post(f"{V1}/projects/{{project_id}}/unarchive")
def unarchive_project(project_id: int, user: User = Depends(get_current_user),
                      db: Session = Depends(get_db)):
    project = _get_project_or_404(db, user.id, project_id)
    project.archived = False
    db.commit()
    return _project_out(project)


# ---------- status engine (Batch 2) --------------------------------------
def _iso_utc(dt):
    """ISO-8601 with an explicit UTC offset. DevAtlas stores naive
    UTC datetimes (the utcnow_naive convention); a browser parses a
    bare ISO string as LOCAL time, which shifted every relative
    time in the UI by the viewer's offset — so the API must say UTC.
    Batch 3: this is what makes 'Last checked x min ago' honest."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.isoformat() + "Z"
    return dt.isoformat()


def _check_out(c: Check) -> dict:
    return {
        "id": c.id, "project_id": c.project_id,
        "status_code": c.status_code, "response_ms": c.response_ms,
        "result": c.result, "note": c.note,
        "checked_at": _iso_utc(c.checked_at),
    }


def _incident_out(inc: Incident, project: Project,
                  current_result: str | None = None) -> dict:
    """Incident wire shape. Active incidents report a live duration
    (now - started_at); resolved ones report the stored duration.
    `kind` is the API name for the model's `trigger` column."""
    if inc.status == "resolved":
        duration_s = inc.duration_s
    else:
        duration_s = max(
            0, int((utcnow_naive() - inc.started_at).total_seconds()))
    return {
        "id": inc.id,
        "project_id": inc.project_id,
        "project_name": project.name,
        "project_slug": project.slug,
        "kind": inc.trigger,
        "status": inc.status,
        "started_at": _iso_utc(inc.started_at),
        "ended_at": _iso_utc(inc.ended_at),
        "duration_s": duration_s,
        "acknowledged_at": _iso_utc(inc.acknowledged_at),
        "resolution": inc.resolution,
        "escalated_at": _iso_utc(inc.escalated_at),
        "summary": inc.summary,
        "project_current_result": current_result,
    }


@app.get(f"{V1}/projects/{{project_id}}/status")
def project_status(project_id: int, user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    """Latest check + 24 h uptime + consecutive failures for one
    project. No check yet -> latest_check None, uptime null."""
    project = _get_project_or_404(db, user.id, project_id)
    latest = poller.latest_check(db, project.id)
    return {
        "project": _project_out(project),
        "latest_check": _check_out(latest) if latest else None,
        "uptime_24h": poller.uptime(db, project.id, 24),
        "consecutive_failures": poller.consecutive_failures(db, project.id),
        "check_url": poller.check_url_for(project),
        "local": local_agent.local_info(db, project),
        "confirmed_group": (
            activity.confirmed_group(db, project.id,
                                     user.flap_confirm_checks)
            if user.flap_damping_enabled else None),
    }


_SERIES_RANGES = {"24h": 24, "7d": 24 * 7, "30d": 24 * 30}


def _p95(values: list) -> int | None:
    """Nearest-rank 95th percentile; None for no measured values."""
    if not values:
        return None
    ordered = sorted(values)
    return ordered[max(0, math.ceil(0.95 * len(ordered)) - 1)]


def _checks_series(db: Session, project_id: int, range_key: str) -> dict:
    """Response-time series for the detail graph (Batch 6).

    24h returns raw per-check points. 7d/30d return hourly buckets
    (avg + p95 ms over measured rows, up/slow/down counts); every
    hour in the window is present, with null averages where nothing
    was measured — a gap in the graph, never a drawn zero.
    """
    hours = _SERIES_RANGES[range_key]
    now = utcnow_naive()
    start = now - timedelta(hours=hours)
    rows = (db.query(Check)
            .filter(Check.project_id == project_id,
                    Check.checked_at >= start)
            .order_by(Check.checked_at.asc(), Check.id.asc())
            .all())
    out = {
        "project_id": project_id,
        "range": range_key,
        "slow_threshold_ms": poller.SLOW_MS,
        "from": _iso_utc(start),
        "to": _iso_utc(now),
    }
    if range_key == "24h":
        out["bucketed"] = False
        out["points"] = [
            {"t": _iso_utc(c.checked_at), "ms": c.response_ms,
             "result": c.result, "status_code": c.status_code}
            for c in rows
        ]
        return out

    out["bucketed"] = True
    buckets: dict = {}
    order: list = []
    cursor = start.replace(minute=0, second=0, microsecond=0)
    while cursor <= now:
        buckets[cursor] = {"t": _iso_utc(cursor), "values": [],
                           "up": 0, "slow": 0, "down": 0, "checks": 0}
        order.append(cursor)
        cursor += timedelta(hours=1)
    for c in rows:
        key = c.checked_at.replace(minute=0, second=0, microsecond=0)
        bucket = buckets.get(key)
        if bucket is None:
            continue
        bucket["checks"] += 1
        if c.result == "down":
            bucket["down"] += 1
        elif c.result == "slow":
            bucket["slow"] += 1
        elif c.result in ("up", "cold-start"):
            bucket["up"] += 1
        if c.response_ms is not None:
            bucket["values"].append(c.response_ms)
    points = []
    for key in order:
        bucket = buckets[key]
        values = bucket.pop("values")
        bucket["avg_ms"] = (round(sum(values) / len(values))
                            if values else None)
        bucket["p95_ms"] = _p95(values)
        points.append(bucket)
    out["points"] = points
    return out


@app.get(f"{V1}/projects/{{project_id}}/checks")
def project_checks(project_id: int, limit: int = 50, offset: int = 0,
                   since: str | None = None,
                   range_param: str | None = Query(None, alias="range"),
                   user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    """Recent check rows, newest first. limit clamped to 1-1000,
    offset to >= 0. since (ISO 8601) keeps only rows checked at
    or after it — the Analytics trend chart's window. An
    unparseable since is a 422, never silently ignored.

    Batch 6: with ?range=24h|7d|30d the same route returns the
    detail graph's series instead (raw points for 24h, hourly
    buckets beyond). An unknown range is a 422."""
    _get_project_or_404(db, user.id, project_id)
    if range_param is not None:
        if range_param not in _SERIES_RANGES:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                "range must be one of 24h, 7d, 30d")
        ratelimit.check_endpoint_allowed("projects/read", str(user.id))
        return _checks_series(db, project_id, range_param)
    limit = max(1, min(1000, limit))
    offset = max(0, offset)
    query = db.query(Check).filter_by(project_id=project_id)
    if since is not None:
        try:
            since_dt = datetime.fromisoformat(since.replace("Z", "+00:00"))
        except ValueError:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                                "since must be ISO 8601")
        if since_dt.tzinfo is not None:
            since_dt = since_dt.astimezone(timezone.utc).replace(tzinfo=None)
        query = query.filter(Check.checked_at >= since_dt)
    rows = (query.order_by(Check.checked_at.desc(), Check.id.desc())
            .offset(offset).limit(limit).all())
    return [_check_out(c) for c in rows]


@app.get(f"{V1}/projects/{{project_id}}/uptime")
def project_uptime(project_id: int, hours: int = 24,
                   user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    """Uptime over the last `hours` (clamped 1-720) from real check
    rows. Empty window -> uptime_pct null, never a fake 100."""
    _get_project_or_404(db, user.id, project_id)
    hours = max(1, min(720, hours))
    return poller.uptime(db, project_id, hours)


@app.get(f"{V1}/projects/{{project_id}}/uptime-days")
def project_uptime_days(project_id: int, days: int = 90,
                        user: User = Depends(get_current_user),
                        db: Session = Depends(get_db)):
    """Per-day uptime for the last `days` calendar days (clamped
    1-90), oldest first, from real check rows. Days with no checks
    are status "none" — never faked green."""
    _get_project_or_404(db, user.id, project_id)
    days = max(1, min(90, days))
    return poller.uptime_days(db, project_id, days)


@app.post(f"{V1}/projects/{{project_id}}/check-now")
async def project_check_now(project_id: int,
                            user: User = Depends(get_current_user),
                            db: Session = Depends(get_db)):
    """Runs one check immediately and records it. Rate-limited
    30/hour/user (a manual check hits an external URL). May take
    ~75 s worst case (15 s first try + 60 s wake-up retry)."""
    ratelimit.check_endpoint_allowed("projects/check-now", str(user.id))
    project = _get_project_or_404(db, user.id, project_id)
    async with poller.make_client() as client:
        row = await poller.check_project(db, project, client)
    if row is None:
        if project.local_only:
            local = local_agent.local_info(db, project)
            if local is not None:
                detail = (
                    "Local service — the laptop agent reports it "
                    f"every ~{local_agent.REPORT_INTERVAL_S} s"
                    + (" (agent silent — laptop off?)"
                       if local["agent_stale"] else ""))
            else:
                detail = "Project runs locally — not monitored by the poller"
        else:
            detail = "Project has no URL to check"
        return {"ok": False, "detail": detail, "check": None}
    return {"ok": True, "check": _check_out(row)}


# ---------- Batch 4: incidents -------------------------------------------
class ResolveIncidentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    note: str | None = Field(default=None, max_length=500)


def _incident_or_404(db: Session, user_id: int,
                     incident_id: int) -> tuple:
    found = incidents.get_incident(db, user_id, incident_id)
    if found is None:
        raise HTTPException(404, "Incident not found")
    return found


@app.get(f"{V1}/incidents")
def list_incidents(status_filter: str = Query("all", alias="status"),
                   project_id: int | None = None,
                   limit: int = 100,
                   user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    """Owner-scoped incidents: active first, then resolved, newest
    first in each group. status: all | active | open |
    acknowledged | resolved."""
    ratelimit.check_endpoint_allowed("incidents/read", str(user.id))
    if status_filter not in ("all", "active", "open", "acknowledged",
                             "resolved"):
        raise HTTPException(422, "Unknown status filter")
    if project_id is not None:
        _get_project_or_404(db, user.id, project_id)
    limit = max(1, min(200, limit))
    rows = incidents.list_incidents(db, user.id, status_filter,
                                    project_id, limit)
    out = []
    for inc, project in rows:
        latest = poller.latest_check(db, project.id)
        out.append(_incident_out(
            inc, project, latest.result if latest else None))
    return {"incidents": out}


@app.get(f"{V1}/incidents/summary")
def incidents_summary(user: User = Depends(get_current_user),
                      db: Session = Depends(get_db)):
    """Headline counts: sidebar badge + Incidents page stat row."""
    ratelimit.check_endpoint_allowed("incidents/read", str(user.id))
    return incidents.summary(db, user.id)


@app.get(f"{V1}/incidents/{{incident_id}}")
def get_incident(incident_id: int,
                 user: User = Depends(get_current_user),
                 db: Session = Depends(get_db)):
    ratelimit.check_endpoint_allowed("incidents/read", str(user.id))
    inc, project = _incident_or_404(db, user.id, incident_id)
    latest = poller.latest_check(db, project.id)
    body = _incident_out(inc, project, latest.result if latest else None)
    body["checks"] = [_check_out(c)
                      for c in incidents.incident_checks(db, inc)]
    return body


@app.post(f"{V1}/incidents/{{incident_id}}/acknowledge")
def acknowledge_incident(incident_id: int,
                         user: User = Depends(get_current_user),
                         db: Session = Depends(get_db)):
    """open -> acknowledged. Re-acking an acknowledged incident is
    a no-op success; acking a resolved one is a 409."""
    ratelimit.check_endpoint_allowed("incidents/mutate", str(user.id))
    inc, project = _incident_or_404(db, user.id, incident_id)
    if inc.status == "resolved":
        raise HTTPException(409, "Incident is already resolved")
    if inc.status == "open":
        incidents.acknowledge(inc, user.id)
        db.commit()
        db.refresh(inc)
        audit.log("incident.acknowledged", user_id=user.id,
                  detail=f"incident:{inc.id}")
    return _incident_out(inc, project)


@app.post(f"{V1}/incidents/{{incident_id}}/resolve")
def resolve_incident(incident_id: int,
                     payload: ResolveIncidentIn | None = None,
                     user: User = Depends(get_current_user),
                     db: Session = Depends(get_db)):
    """Manual close. The same failure run will not reopen it (see
    app.incidents); a fresh run after recovery opens a new one."""
    ratelimit.check_endpoint_allowed("incidents/mutate", str(user.id))
    inc, project = _incident_or_404(db, user.id, incident_id)
    if inc.status == "resolved":
        raise HTTPException(409, "Incident is already resolved")
    note = payload.note.strip() if payload and payload.note else None
    incidents.resolve(inc, utcnow_naive(), "manual", note)
    activity.emit_incident_resolved(db, project, inc)
    db.commit()
    db.refresh(inc)
    audit.log("incident.resolved_manual", user_id=user.id,
              detail=f"incident:{inc.id}")
    return _incident_out(inc, project)


# ------------------------------------------------------------------ #
# Integrations (Batch 5)                                              #
# ------------------------------------------------------------------ #

class RenderServiceIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    service_id: str = Field(min_length=1, max_length=64)


def _integrations_out(db: Session, project: Project) -> dict:
    return {
        "github": integrations.github_out(db, project),
        "render": integrations.render_out(db, project),
    }


@app.get("/api/v1/projects/{project_id}/integrations")
def get_integrations(
    project_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ratelimit.check_endpoint_allowed("integrations/read", str(user.id))
    project = _get_project_or_404(db, user.id, project_id)
    return _integrations_out(db, project)


@app.post("/api/v1/projects/{project_id}/integrations/github/sync")
def sync_github_integration(
    project_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ratelimit.check_endpoint_allowed("integrations/sync", str(user.id))
    project = _get_project_or_404(db, user.id, project_id)
    row = integrations.sync_github(db, project)
    audit.log("integration.github_sync", user_id=user.id,
              detail=f"project={project_id} status={row.last_status}")
    return _integrations_out(db, project)


@app.post("/api/v1/projects/{project_id}/integrations/render/sync")
def sync_render_integration(
    project_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ratelimit.check_endpoint_allowed("integrations/sync", str(user.id))
    project = _get_project_or_404(db, user.id, project_id)
    row = integrations.sync_render(db, project)
    audit.log("integration.render_sync", user_id=user.id,
              detail=f"project={project_id} status={row.last_status}")
    return _integrations_out(db, project)


@app.put("/api/v1/projects/{project_id}/integrations/render")
def set_render_service(
    project_id: int,
    body: RenderServiceIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ratelimit.check_endpoint_allowed("integrations/configure", str(user.id))
    project = _get_project_or_404(db, user.id, project_id)
    service_id = body.service_id.strip()
    if not integrations.RENDER_SERVICE_ID_RE.match(service_id):
        raise HTTPException(
            status_code=422,
            detail="That does not look like a Render service ID (srv-...).",
        )
    row = integrations.get_or_create(db, project.id, "render")
    row.external_id = service_id
    db.commit()
    audit.log("integration.render_configure", user_id=user.id,
              detail=f"project={project_id}")
    return _integrations_out(db, project)


# ------------------------------------------------------------------ #
# Batch 6: project detail data + activity timeline                    #
# ------------------------------------------------------------------ #

@app.get(f"{V1}/projects/{{project_id}}/deploys")
def project_deploys(project_id: int, limit: int = 10,
                    user: User = Depends(get_current_user),
                    db: Session = Depends(get_db)):
    """Last deploys for the detail page (limit clamped 1-50),
    with honest provider states: Render not configured says so,
    Vercel reports not connected. Failed deploys carry their
    Render dashboard (logs) URL when it can be built from real
    ids — never a guessed link."""
    ratelimit.check_endpoint_allowed("projects/read", str(user.id))
    project = _get_project_or_404(db, user.id, project_id)
    limit = max(1, min(50, limit))
    return integrations.deploys_out(db, project, limit)


@app.get(f"{V1}/projects/{{project_id}}/commits")
def project_commits(project_id: int, limit: int = 5,
                    user: User = Depends(get_current_user),
                    db: Session = Depends(get_db)):
    """Last commits from the stored GitHub snapshot (limit clamped
    1-20). No repo / never synced are explicit states in the
    payload, not an empty list pretending to be the truth."""
    ratelimit.check_endpoint_allowed("projects/read", str(user.id))
    project = _get_project_or_404(db, user.id, project_id)
    limit = max(1, min(20, limit))
    return integrations.commits_out(db, project, limit)


def _event_out(ev, project: Project) -> dict:
    return {
        "id": ev.id,
        "kind": ev.kind,
        "project_id": ev.project_id,
        "project_name": project.name,
        "project_slug": project.slug,
        "title": ev.title,
        "detail": ev.detail,
        "ref_id": ev.ref_id,
        "occurred_at": _iso_utc(ev.occurred_at),
    }


@app.get(f"{V1}/activity")
def activity_timeline(limit: int = 50, before: str | None = None,
                      kind: str = "all",
                      user: User = Depends(get_current_user),
                      db: Session = Depends(get_db)):
    """Merged activity timeline, newest first. kind filters by
    group: all | deploys | incidents | commits | status. Cursor
    pagination via next_cursor (pass it back as `before`); a
    malformed cursor or filter is a 422. Owner-scoped: only the
    caller's events, ever."""
    ratelimit.check_endpoint_allowed("activity/read", str(user.id))
    if kind not in activity.FILTERS:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT,
            "kind must be one of all, deploys, incidents, commits, status")
    cursor = None
    if before is not None:
        try:
            cursor = activity.decode_cursor(before)
        except ValueError:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT, "Invalid cursor")
    limit = max(1, min(100, limit))
    rows, next_cursor = activity.list_events(db, user.id, limit,
                                             cursor, kind)
    return {"events": [_event_out(ev, p) for ev, p in rows],
            "next_cursor": next_cursor}


# ---------- Batch 7: local agent -------------------------------------------
class AgentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=100)


class ServiceIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=100)
    slug: str | None = Field(default=None, max_length=80)
    kind: str = Field(default="http", max_length=10)
    host: str = Field(default="127.0.0.1", min_length=1, max_length=255)
    port: int = Field(ge=1, le=65535)
    path: str = Field(default="/", max_length=500)
    expected_status: int | None = Field(default=None, ge=100, le=599)
    slow_ms: int = Field(default=2000, ge=100, le=60000)
    # Link an existing local-only project, or omit to create one.
    project_id: int | None = None

    @field_validator("kind")
    @classmethod
    def _kind_ok(cls, v: str) -> str:
        if v not in local_agent.SERVICE_KINDS:
            raise ValueError("kind must be http or tcp")
        return v

    @field_validator("path")
    @classmethod
    def _path_ok(cls, v: str) -> str:
        v = v.strip() or "/"
        if not v.startswith("/"):
            raise ValueError("path must start with /")
        return v

    @field_validator("host")
    @classmethod
    def _host_ok(cls, v: str) -> str:
        v = v.strip()
        if not v or any(c in v for c in " \t/\\"):
            raise ValueError("host must be a hostname or IP")
        return v


class ServicePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(default=None, min_length=1, max_length=100)
    kind: str | None = Field(default=None, max_length=10)
    host: str | None = Field(default=None, min_length=1, max_length=255)
    port: int | None = Field(default=None, ge=1, le=65535)
    path: str | None = Field(default=None, max_length=500)
    expected_status: int | None = Field(default=None, ge=100, le=599)
    slow_ms: int | None = Field(default=None, ge=100, le=60000)
    enabled: bool | None = None


class ServiceReportIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    slug: str = Field(min_length=1, max_length=80)
    reachable: bool
    status_code: int | None = Field(default=None, ge=100, le=599)
    response_ms: int | None = Field(default=None, ge=0, le=600000)
    note: str | None = Field(default=None, max_length=500)


class AgentReportIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    agent_version: str | None = Field(default=None, max_length=50)
    hostname: str | None = Field(default=None, max_length=200)
    host: dict | None = None
    services: list[ServiceReportIn] = Field(default_factory=list,
                                            max_length=100)


def _agent_out(db: Session, agent: LocalAgent) -> dict:
    services = (db.query(LocalService)
                .filter_by(agent_id=agent.id)
                .order_by(LocalService.id).all())
    host = None
    if agent.last_host_json:
        try:
            host = json.loads(agent.last_host_json)
        except ValueError:
            host = None
    return {
        "id": agent.id,
        "name": agent.name,
        "hostname": agent.hostname,
        "agent_version": agent.agent_version,
        "last_seen_at": (agent.last_seen_at.isoformat() + "Z"
                         if agent.last_seen_at else None),
        "stale": local_agent.is_stale(agent),
        "stale_after_s": local_agent.STALE_AFTER_S,
        "report_interval_s": local_agent.REPORT_INTERVAL_S,
        "host": host,
        "created_at": (agent.created_at.isoformat() + "Z"
                       if agent.created_at else None),
        "services": [_service_out(s) for s in services],
    }


def _service_out(s: LocalService) -> dict:
    return {
        "id": s.id,
        "agent_id": s.agent_id,
        "project_id": s.project_id,
        "name": s.name,
        "slug": s.slug,
        "kind": s.kind,
        "host": s.host,
        "port": s.port,
        "path": s.path,
        "expected_status": s.expected_status,
        "slow_ms": s.slow_ms,
        "enabled": s.enabled,
    }


def _agent_or_404(db: Session, user_id: int, agent_id: int) -> LocalAgent:
    agent = (db.query(LocalAgent)
             .filter_by(id=agent_id, user_id=user_id).first())
    if agent is None:
        raise HTTPException(404, "Agent not found")
    return agent


@app.post(f"{V1}/agents", status_code=status.HTTP_201_CREATED)
def create_agent(body: AgentIn, user: User = Depends(get_current_user),
                 db: Session = Depends(get_db)):
    """Creates a local agent. The response carries the raw token
    exactly once — only its hash is stored, so it can never be
    shown again. Lost token = delete the agent and make a new one."""
    ratelimit.check_endpoint_allowed("agents/manage", str(user.id))
    agent, raw = local_agent.issue_token(db, user.id, body.name.strip())
    db.commit()
    db.refresh(agent)
    audit.log("agent.created", detail=str(agent.id))
    return {"agent": _agent_out(db, agent), "token": raw}


@app.get(f"{V1}/agents")
def list_agents(user: User = Depends(get_current_user),
                db: Session = Depends(get_db)):
    ratelimit.check_endpoint_allowed("agents/read", str(user.id))
    rows = (db.query(LocalAgent).filter_by(user_id=user.id)
            .order_by(LocalAgent.id).all())
    return [_agent_out(db, a) for a in rows]


@app.delete(f"{V1}/agents/{{agent_id}}")
def delete_agent(agent_id: int, user: User = Depends(get_current_user),
                 db: Session = Depends(get_db)):
    """Deletes the agent and its services (the token dies with the
    row). Linked projects stay as plain local-only projects."""
    ratelimit.check_endpoint_allowed("agents/manage", str(user.id))
    agent = _agent_or_404(db, user.id, agent_id)
    # Explicit child delete: the FK cascade covers Postgres, but
    # the ORM must not depend on the dialect enforcing it.
    (db.query(LocalService).filter_by(agent_id=agent.id)
     .delete(synchronize_session=False))
    db.delete(agent)
    db.commit()
    audit.log("agent.deleted", detail=str(agent_id))
    return {"ok": True}


@app.post(f"{V1}/agents/{{agent_id}}/services",
          status_code=status.HTTP_201_CREATED)
def create_service(agent_id: int, body: ServiceIn,
                   user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    """Adds a service to an agent. Without project_id a local
    project is created for it (type local, local_only). Linking
    an existing project requires it to be local-only already — a
    poller-monitored project must not gain a second checker."""
    ratelimit.check_endpoint_allowed("agents/manage", str(user.id))
    agent = _agent_or_404(db, user.id, agent_id)
    slug = _slugify(body.slug or body.name)
    if not slug:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            "slug must contain letters or digits")
    if (db.query(LocalService)
            .filter_by(agent_id=agent.id, slug=slug).first()):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            "slug already used by this agent")
    if body.project_id is not None:
        project = _get_project_or_404(db, user.id, body.project_id)
        if not project.local_only:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                "Project is poller-monitored; link a local-only "
                "project or create a new one")
        if local_agent.service_for_project(db, project.id) is not None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                                "Project already has a local service")
    else:
        project = Project(
            user_id=user.id, name=body.name.strip(),
            slug=_unique_slug(db, user.id, _slugify(body.name)),
            description="Local service monitored by the laptop agent.",
            type="local", local_only=True, verified=False,
            check_interval_minutes=1, tier="free", archived=False)
        db.add(project)
        db.flush()
    service = LocalService(
        agent_id=agent.id, user_id=user.id, project_id=project.id,
        name=body.name.strip(), slug=slug, kind=body.kind,
        host=body.host, port=body.port, path=body.path,
        expected_status=body.expected_status, slow_ms=body.slow_ms,
        enabled=True)
    db.add(service)
    db.commit()
    db.refresh(service)
    return _service_out(service)


@app.patch(f"{V1}/agents/{{agent_id}}/services/{{service_id}}")
def update_service(agent_id: int, service_id: int, body: ServicePatch,
                   user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    ratelimit.check_endpoint_allowed("agents/manage", str(user.id))
    agent = _agent_or_404(db, user.id, agent_id)
    service = (db.query(LocalService)
               .filter_by(id=service_id, agent_id=agent.id).first())
    if service is None:
        raise HTTPException(404, "Service not found")
    data = body.model_dump(exclude_unset=True)
    if "kind" in data and data["kind"] not in local_agent.SERVICE_KINDS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            "kind must be http or tcp")
    if "path" in data and data["path"] is not None:
        data["path"] = data["path"].strip() or "/"
        if not data["path"].startswith("/"):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                                "path must start with /")
    for field, value in data.items():
        setattr(service, field, value)
    db.commit()
    db.refresh(service)
    return _service_out(service)


@app.delete(f"{V1}/agents/{{agent_id}}/services/{{service_id}}")
def delete_service(agent_id: int, service_id: int,
                   user: User = Depends(get_current_user),
                   db: Session = Depends(get_db)):
    ratelimit.check_endpoint_allowed("agents/manage", str(user.id))
    agent = _agent_or_404(db, user.id, agent_id)
    service = (db.query(LocalService)
               .filter_by(id=service_id, agent_id=agent.id).first())
    if service is None:
        raise HTTPException(404, "Service not found")
    db.delete(service)
    db.commit()
    return {"ok": True}


@app.post(f"{V1}/agent/report")
def agent_report(body: AgentReportIn, request: Request,
                 db: Session = Depends(get_db)):
    """Local-agent ingest (Batch 7). Bearer-token auth
    (Authorization: Bearer <token> or X-Agent-Token); no cookies,
    hence the CSRF exemption in the middleware. Bad token -> one
    generic 401. Classification and incident/activity handling
    are the poller's, via local_agent.process_report."""
    raw = request.headers.get("x-agent-token")
    if not raw:
        auth = request.headers.get("authorization", "")
        if auth.lower().startswith("bearer "):
            raw = auth[7:].strip()
    agent = local_agent.authenticate(db, raw)
    if agent is None:
        audit.log("agent.report_rejected",
                  detail=f"ip={_client_ip(request)}")
        raise HTTPException(status.HTTP_401_UNAUTHORIZED,
                            "Invalid agent token")
    ratelimit.check_endpoint_allowed("agents/report", str(agent.id))
    result = local_agent.process_report(
        db, agent, body.model_dump())
    db.commit()
    return {"ok": True, **result}
