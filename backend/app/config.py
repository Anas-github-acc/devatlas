"""DevAtlas backend — config.

Security: SECRET_KEY must come from the environment in any non-dev run.
A hard-coded default is kept ONLY for local development (ENV=development,
the default, with a SQLite DATABASE_URL). If the default key is used while
the app looks like production — ENV is "production", or DATABASE_URL
points at a real Postgres — the process refuses to start instead of
silently issuing forgeable JWTs.
"""
import os

from dotenv import load_dotenv

load_dotenv()

ENV = os.environ.get("ENV", "development").lower()
DATABASE_URL = os.environ.get("DATABASE_URL", "sqlite:///./devatlas.db")

_DEV_DEFAULT_SECRET = "dev-only-insecure-secret-change-me"
SECRET_KEY = os.environ.get("SECRET_KEY", _DEV_DEFAULT_SECRET)

if SECRET_KEY == _DEV_DEFAULT_SECRET:
    _looks_like_prod = ENV == "production" or not DATABASE_URL.startswith("sqlite")
    if _looks_like_prod:
        raise RuntimeError(
            "SECRET_KEY is the insecure dev default but the app looks like "
            "production (ENV=%r, DATABASE_URL is not SQLite). Set a strong "
            "SECRET_KEY via the environment." % ENV
        )

JWT_ALGORITHM = "HS256"

# Access tokens are short-lived; refresh tokens (7 days) renew them.
ACCESS_EXPIRE_MINUTES = int(os.environ.get("ACCESS_EXPIRE_MINUTES", "15"))
REFRESH_EXPIRE_DAYS = int(os.environ.get("REFRESH_EXPIRE_DAYS", "7"))

# CORS: comma-separated allowed origins. Local dev defaults; production
# sets this to the Vercel frontend URL (never "*" with credentials).
CORS_ORIGINS = [o.strip() for o in os.environ.get(
    "CORS_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173,"
    "http://localhost:4173,http://127.0.0.1:4173").split(",") if o.strip()]

# --- Email verification -----------------------------------------------
# Email verification codes: 6 digits, 15 minutes, 5 attempts per code.
EMAIL_CODE_LENGTH = 6
EMAIL_CODE_EXPIRE_MINUTES = int(os.environ.get("EMAIL_CODE_EXPIRE_MINUTES", "15"))
EMAIL_CODE_MAX_ATTEMPTS = 5

# Mailer: if RESEND_API_KEY is set, codes go out via Resend; otherwise
# (local dev) they are appended to backend/dev_outbox.log. Never put a
# key in code; it comes from the environment only.
RESEND_API_KEY = os.environ.get("RESEND_API_KEY", "")
MAIL_FROM = os.environ.get("MAIL_FROM", "DevAtlas <noreply@devatlas.app>")
MAIL_DEV_OUTBOX = os.environ.get(
    "MAIL_DEV_OUTBOX",
    os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                 "dev_outbox.log"))

# --- Integrations (Batch 5) -------------------------------------------
# Server-side read-only tokens. They are used for provider API calls
# and are NEVER returned to clients or written to logs. GitHub works
# unauthenticated for public repos (low rate limit); a token raises
# the limit and unlocks private repos. On Khalid's Windows laptop the
# token already lives in HKCU\Environment (his git push token), so
# fall back to it when the env var is absent — local-dev convenience
# only; production sets the env var.
def _github_token() -> str:
    token = os.environ.get("GITHUB_TOKEN", "")
    if token:
        return token
    try:
        import winreg

        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Environment") as key:
            return str(winreg.QueryValueEx(key, "GITHUB_TOKEN")[0])
    except Exception:
        return ""


GITHUB_TOKEN = _github_token()
# Render: set RENDER_API_KEY in the backend .env to enable sync.
# Absent = the UI shows an honest "not configured" state.
RENDER_API_KEY = os.environ.get("RENDER_API_KEY", "")

# TOTP 2FA (authenticator app): 30 s step, accept +-1 step of clock skew.
TOTP_ISSUER = "DevAtlas"
TOTP_VALID_WINDOW = 1
BACKUP_CODE_COUNT = 10

# --- Login brute-force protection --------------------------------------
LOGIN_MAX_FAILURES = int(os.environ.get("LOGIN_MAX_FAILURES", "5"))
LOGIN_FAILURE_WINDOW_S = int(os.environ.get("LOGIN_FAILURE_WINDOW_S", "900"))  # 15 min
LOGIN_LOCKOUT_S = int(os.environ.get("LOGIN_LOCKOUT_S", "900"))  # 15 min
LOGIN_MAX_PER_IP = int(os.environ.get("LOGIN_MAX_PER_IP", "20"))  # per 15 min

# --- Request body size limit -------------------------------------------
MAX_BODY_BYTES = int(os.environ.get("MAX_BODY_BYTES", "1048576"))  # 1 MiB

# Minimum password length: 8.
MIN_PASSWORD_LENGTH = 8

# --- HttpOnly cookie flags ----------------------------------------------
# IS_PROD is decided by ENV only — never by the DATABASE_URL. Local dev
# runs against the real Neon Postgres DB, but it is still plain HTTP:
# Secure cookies would be set and then never sent back, which breaks
# every mutation (CSRF double-submit can never pass). Prod is genuinely
# cross-site (Vercel frontend, Render API) so cookies need SameSite=None;
# Secure. Dev uses SameSite=Lax, Secure off, and is same-origin through
# the Vite /api proxy, so Lax works there. (The SECRET_KEY fail-fast
# above still treats a non-SQLite DATABASE_URL as production-like — that
# check is about key strength, not cookies, and stays as is.)
IS_PROD = ENV == "production"
COOKIE_SECURE = IS_PROD
COOKIE_SAMESITE = "none" if IS_PROD else "lax"
assert not (COOKIE_SAMESITE == "none" and not COOKIE_SECURE), \
    "SameSite=None requires Secure"

# Registration gate: a personal deployment serves exactly one owner.
# Production defaults CLOSED; local dev defaults open so tests and
# first-run setup keep working. Set REGISTRATION_OPEN=1 explicitly
# to reopen (e.g. a fresh install that still needs its owner account).
REGISTRATION_OPEN = os.environ.get(
    "REGISTRATION_OPEN", "0" if IS_PROD else "1") == "1"

# FRONTEND_URL is the base URL baked into password-reset links.
FRONTEND_URL = os.environ.get("FRONTEND_URL", "http://localhost:5173").rstrip("/")
# Password-reset tokens: single-use, 30 minutes.
RESET_TOKEN_EXPIRE_MINUTES = int(os.environ.get("RESET_TOKEN_EXPIRE_MINUTES", "30"))
# MIGRATION_DATABASE_URL: the owner-role connection Alembic uses at
# startup. Falls back to DATABASE_URL.
MIGRATION_DATABASE_URL = os.environ.get("MIGRATION_DATABASE_URL", DATABASE_URL)

# --- Status engine (Batch 2) -------------------------------------------
# The in-process poller loop starts from the app lifespan. Tests set
# POLLER_ENABLED=0 so no background loop runs inside TestClient.
POLLER_ENABLED = os.environ.get("POLLER_ENABLED", "1") == "1"
POLLER_TICK_SECONDS = int(os.environ.get("POLLER_TICK_SECONDS", "30"))
