"""JWT auth: Argon2 password hashing + short-lived access tokens and
rotating, revocable refresh tokens.

Tokens live in HttpOnly cookies, never in localStorage or any
JS-readable store.

- Access token: 15 minutes, claim type="access", cookie
  __Secure-dv_access in production (plain dv_access in dev).
- Refresh token: opaque random string, 7 days, SHA-256 hash stored in
  refresh_tokens, cookie __Secure-dv_refresh in production, path-scoped
  to /api/v1/auth (only the refresh/logout endpoints need it). Refresh
  rotates (old token revoked, new one issued).
- CSRF token: random 32-byte value, cookie __Secure-dv_csrf in
  production (HttpOnly — the frontend reads it from the GET /auth/csrf
  JSON body, never from document.cookie). Double-submit + Origin check
  on every mutation (CSRF middleware in main.py).
- Logout revokes one token; logout-all revokes every token of the user.
- Password hashes are Argon2id.
- The totp_pending token for the 2FA second step stays a short-lived
  JWT in the JSON body, held only in React state: it does not persist
  across reloads, and a reload mid-2FA just restarts login.

Cookie names are dv_* (not Rung's cp_*): on localhost both apps share
the `localhost` cookie scope (ports do not separate cookies), so
distinct names avoid cross-app collisions in dev.

JWTs use PyJWT.
"""
import hashlib
import secrets
from datetime import timedelta

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import Depends, HTTPException, Request, Response, status
import jwt
from sqlalchemy.orm import Session

from . import audit
from .config import (
    ACCESS_EXPIRE_MINUTES,
    COOKIE_SAMESITE,
    COOKIE_SECURE,
    JWT_ALGORITHM,
    REFRESH_EXPIRE_DAYS,
    SECRET_KEY,
)
from .db import get_db
from .localtime import utcnow_naive
from .models import RefreshToken, User


def _cookie_name(base: str) -> str:
    return f"__Secure-{base}" if COOKIE_SECURE else base


ACCESS_COOKIE = _cookie_name("dv_access")
REFRESH_COOKIE = _cookie_name("dv_refresh")
CSRF_COOKIE = _cookie_name("dv_csrf")

# Readable session marker — value "1", no token material. Lets the
# frontend skip the /auth/me boot call when the user is certainly
# logged out (no marker => no session). Deliberately NOT HttpOnly
# (JS must read it) and NOT __Secure-prefixed (dev is plain HTTP;
# the marker is worthless to steal).
SESSION_MARKER_COOKIE = "dv_session"

# Grace window for refresh-token rotation races. Two benign events
# present an already-rotated token: (1) two tabs/devices refreshing
# at the same time with the same token — the loser hits the reuse
# path; (2) a reload during a cold start loses the response (with
# the new cookies) after the server already rotated, so the next boot
# presents the old token. With zero grace both killed the whole token
# family and forced a fresh login. A token revoked within this window
# is treated as a benign race, not theft.
# Tradeoff: a stolen token stays usable for at most this many seconds
# after a legitimate rotation; reuse after the window still revokes
# the whole family.
REFRESH_GRACE_SECONDS = 60

_ph = PasswordHasher()

# A fixed Argon2 hash of a password nobody knows: verified when the
# login email does not exist, so a wrong-email login costs the same
# time as a wrong-password login (no timing oracle).
_DUMMY_HASH = _ph.hash("no-such-password-" + secrets.token_hex(16))


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    if password_hash is None:
        return False
    try:
        return bool(_ph.verify(password_hash, password))
    except (VerifyMismatchError, Exception):
        return False


def verify_password_dummy(password: str) -> bool:
    """Burns the same Argon2 time as a real check; always False."""
    return verify_password(password, _DUMMY_HASH)


def create_access_token(user_id: int) -> str:
    expire = utcnow_naive() + timedelta(minutes=ACCESS_EXPIRE_MINUTES)
    return jwt.encode(
        {"sub": str(user_id), "type": "access", "exp": expire},
        SECRET_KEY, algorithm=JWT_ALGORITHM)


def create_totp_pending_token(user_id: int) -> str:
    """Short-lived token for the 2FA second step: proves the password
    was just accepted, but grants nothing by itself. 5 minutes."""
    expire = utcnow_naive() + timedelta(minutes=5)
    return jwt.encode(
        {"sub": str(user_id), "type": "totp_pending", "exp": expire},
        SECRET_KEY, algorithm=JWT_ALGORITHM)


def decode_totp_pending_token(raw: str) -> int | None:
    """Returns the user id if the token is a live totp_pending token."""
    try:
        payload = jwt.decode(raw, SECRET_KEY, algorithms=[JWT_ALGORITHM])
        if payload.get("type") != "totp_pending":
            return None
        return int(payload["sub"])
    except (jwt.InvalidTokenError, KeyError, ValueError):
        return None


def _new_refresh_token(db: Session, user_id: int) -> str:
    """Creates a refresh token row and returns the raw token (shown once)."""
    raw = secrets.token_urlsafe(32)
    db.add(RefreshToken(
        user_id=user_id,
        token_hash=hashlib.sha256(raw.encode("utf-8")).hexdigest(),
        expires_at=utcnow_naive() + timedelta(days=REFRESH_EXPIRE_DAYS),
    ))
    db.commit()
    return raw


def issue_tokens(db: Session, user_id: int) -> dict:
    return {
        "access_token": create_access_token(user_id),
        "refresh_token": _new_refresh_token(db, user_id),
        "token_type": "bearer",
    }


def _find_refresh_token(db: Session, raw: str) -> RefreshToken | None:
    token_hash = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    return db.query(RefreshToken).filter_by(token_hash=token_hash).first()


def refresh_tokens(db: Session, raw: str) -> tuple[dict, int] | None:
    """Validates a refresh token and rotates it.
    Returns (new tokens, user_id) or None.

    Reuse detection: the rotation is one atomic UPDATE ... WHERE
    revoked_at IS NULL, so two concurrent refreshes with the same
    token cannot both succeed. Presenting a token rotated within
    REFRESH_GRACE_SECONDS is a benign race (second tab, or a reload
    that lost the rotation response) — a fresh pair is minted. The
    grace applies only while the rotation's replacement token is still
    live; after a family revoke there is no live token, so a replay
    stays dead. Only a token revoked MORE than the window ago (still
    unexpired) is treated as theft: the whole token family is revoked.
    """
    token_hash = hashlib.sha256(raw.encode("utf-8")).hexdigest()
    now = utcnow_naive()
    row = db.query(RefreshToken).filter_by(token_hash=token_hash).first()
    if row is None:
        return None
    rotated = db.query(RefreshToken).filter(
        RefreshToken.token_hash == token_hash,
        RefreshToken.revoked_at.is_(None),
        RefreshToken.expires_at > now,
    ).update({"revoked_at": now}, synchronize_session=False)
    db.commit()
    if rotated:
        return issue_tokens(db, row.user_id), row.user_id
    # No live token matched. Re-fetch: the token may have been rotated
    # moments ago by a twin request, or by a request whose response was
    # lost (reload during a cold start).
    row = db.query(RefreshToken).filter_by(token_hash=token_hash).first()
    if row is not None and row.revoked_at is not None and row.expires_at > now:
        if (now - row.revoked_at).total_seconds() <= REFRESH_GRACE_SECONDS:
            live = db.query(RefreshToken).filter(
                RefreshToken.user_id == row.user_id,
                RefreshToken.revoked_at.is_(None),
                RefreshToken.expires_at > now,
            ).first()
            if live is not None:
                audit.log("auth.refresh_grace", user_id=row.user_id)
                return issue_tokens(db, row.user_id), row.user_id
        audit.log("auth.refresh_reused", user_id=row.user_id)
        revoke_all_refresh_tokens(db, row.user_id)
    return None


def revoke_refresh_token(db: Session, raw: str) -> bool:
    row = _find_refresh_token(db, raw)
    if row is None or row.revoked_at is not None:
        return False
    row.revoked_at = utcnow_naive()
    db.commit()
    return True


def revoke_all_refresh_tokens(db: Session, user_id: int) -> int:
    rows = db.query(RefreshToken).filter(
        RefreshToken.user_id == user_id,
        RefreshToken.revoked_at.is_(None)).all()
    now = utcnow_naive()
    for row in rows:
        row.revoked_at = now
    db.commit()
    return len(rows)


# --- HttpOnly cookies + CSRF token ---------------------------------------

def new_csrf_token() -> str:
    """32 random bytes, urlsafe. Stateless: validity is equality with
    the dv_csrf cookie, so no server state and no DB hit per mutation."""
    return secrets.token_urlsafe(32)


def _cookie_kwargs(*, path: str = "/") -> dict:
    return {"httponly": True, "secure": COOKIE_SECURE,
            "samesite": COOKIE_SAMESITE, "path": path}


def set_auth_cookies(response: Response, access: str, refresh: str,
                     csrf_token: str | None = None) -> None:
    """Sets dv_access (15 min) + dv_refresh (7 days, path-scoped to
    /api/v1/auth — only the refresh/logout endpoints read it). When
    csrf_token is given, the dv_csrf cookie is set/rotated too.
    Also plants the readable dv_session marker."""
    response.set_cookie(ACCESS_COOKIE, access,
                        max_age=ACCESS_EXPIRE_MINUTES * 60, **_cookie_kwargs())
    response.set_cookie(REFRESH_COOKIE, refresh,
                        max_age=REFRESH_EXPIRE_DAYS * 86400,
                        **_cookie_kwargs(path="/api/v1/auth"))
    set_session_marker(response)
    if csrf_token is not None:
        response.set_cookie(CSRF_COOKIE, csrf_token,
                            max_age=REFRESH_EXPIRE_DAYS * 86400,
                            **_cookie_kwargs())


def set_session_marker(response: Response) -> None:
    """Plants the readable dv_session marker. Called by
    set_auth_cookies and by /auth/me on success, so a session created
    before the marker existed still gets one on its next call."""
    response.set_cookie(SESSION_MARKER_COOKIE, "1",
                        max_age=REFRESH_EXPIRE_DAYS * 86400,
                        secure=COOKIE_SECURE, samesite=COOKIE_SAMESITE,
                        path="/")


def set_csrf_cookie(response: Response, token: str) -> None:
    """Sets only the dv_csrf cookie (used by GET /auth/csrf). Same
    flags as the auth cookies."""
    response.set_cookie(CSRF_COOKIE, token,
                        max_age=REFRESH_EXPIRE_DAYS * 86400, **_cookie_kwargs())


def clear_auth_cookies(response: Response) -> None:
    """Deletes all auth cookies, including the dv_session marker.
    The path (and Secure/SameSite) must match the set, or the browser
    keeps the old cookies."""
    for name, path in ((ACCESS_COOKIE, "/"), (REFRESH_COOKIE, "/api/v1/auth"),
                       (CSRF_COOKIE, "/"), (SESSION_MARKER_COOKIE, "/")):
        response.delete_cookie(name, path=path, secure=COOKIE_SECURE,
                               samesite=COOKIE_SAMESITE)


def get_current_user(
    request: Request,
    db: Session = Depends(get_db),
) -> User:
    """Reads the access JWT from the dv_access cookie only. No
    Authorization header, no ?token= query param — both are deleted,
    so there is no second credential path for XSS to steal."""
    raw = request.cookies.get(ACCESS_COOKIE)
    if not raw:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing token")
    try:
        payload = jwt.decode(raw, SECRET_KEY, algorithms=[JWT_ALGORITHM])
        if payload.get("type") != "access":
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token")
        user_id = int(payload["sub"])
    except (jwt.InvalidTokenError, KeyError, ValueError):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token")
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User not found")
    return user
