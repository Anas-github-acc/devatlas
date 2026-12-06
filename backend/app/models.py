"""DevAtlas database models — Batch 1.

Plan §8 (7 tables): users, projects, integrations, checks, incidents,
deploys, actions. Plus the auth tables (refresh tokens, email
verification, password reset, TOTP, backup codes).

Rules enforced here:
- users.email unique.
- projects.slug unique per user (a user cannot have two projects with
  the same slug); all project rows carry user_id so ownership checks
  are one filter away.
- Every user-owned row is reached through user_id. Foreign keys use
  ON DELETE CASCADE where the child row is meaningless without the
  parent.
- `projects.verified` is server-determined only (set by the seed script
  or by Batch 2's checker after a real probe). The API never accepts
  it from a client — a fake status must not be writable through the
  API.
"""
from .localtime import utcnow_naive

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)

from .db import Base


def _now():
    return utcnow_naive()


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True)
    email = Column(String, unique=True, nullable=False, index=True)
    # NULL for accounts with no password (reserved for future OAuth).
    # Password login for them is a plain 401.
    password_hash = Column(String, nullable=True)
    # Email verified via a code at signup; TOTP 2FA is optional.
    email_verified = Column(Boolean, nullable=False, default=False)
    totp_enabled = Column(Boolean, nullable=False, default=False)
    # Batch 8 flap-damping (opt-in): when enabled, a status group
    # must persist for flap_confirm_checks consecutive checks
    # before badges/buckets/activity treat it as real. Default
    # off = pre-Batch-8 semantics exactly.
    flap_damping_enabled = Column(Boolean, nullable=False, default=False)
    flap_confirm_checks = Column(Integer, nullable=False, default=2)
    created_at = Column(DateTime, default=_now, nullable=False)


class RefreshToken(Base):
    """Hashed refresh tokens (SHA-256 of the raw token). Revocation is
    a row flag — logout revokes the token, logout-all revokes the
    user's set, reuse revokes the whole family."""

    __tablename__ = "refresh_tokens"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"),
                     nullable=False, index=True)
    token_hash = Column(String, nullable=False, unique=True, index=True)
    expires_at = Column(DateTime, nullable=False)
    revoked_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=_now, nullable=False)


class EmailVerification(Base):
    """One-time 6-digit signup code. Only the SHA-256 hash is stored;
    a code expires after EMAIL_CODE_EXPIRE_MINUTES and dies after
    EMAIL_CODE_MAX_ATTEMPTS wrong guesses. Old rows are deleted when a
    new code is issued so exactly one live code exists per user."""

    __tablename__ = "email_verifications"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"),
                     nullable=False, index=True)
    email = Column(String, nullable=False)
    code_hash = Column(String, nullable=False)
    expires_at = Column(DateTime, nullable=False)
    attempts = Column(Integer, nullable=False, default=0)
    used_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=_now, nullable=False)


class PasswordResetToken(Base):
    """Single-use password-reset token. Only the SHA-256 hash of the
    32-byte token is stored; a token expires after
    RESET_TOKEN_EXPIRE_MINUTES and dies once used. Issuing a new token
    invalidates older rows."""

    __tablename__ = "password_reset_tokens"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"),
                     nullable=False, index=True)
    token_hash = Column(String, nullable=False, unique=True, index=True)
    expires_at = Column(DateTime, nullable=False)
    used_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=_now, nullable=False)


class TotpSecret(Base):
    """Per-user TOTP secret for authenticator-app 2FA. The secret is
    stored encrypted with a key derived from SECRET_KEY (see app.totp),
    never in plaintext. A row exists only while 2FA is being set up or
    is enabled; disabling 2FA deletes it."""

    __tablename__ = "totp_secrets"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"),
                     nullable=False, unique=True, index=True)
    secret_encrypted = Column(String, nullable=False)
    created_at = Column(DateTime, default=_now, nullable=False)


class BackupCode(Base):
    """Single-use 2FA backup codes (SHA-256 hashed). Shown to the user
    once when 2FA is enabled or regenerated; a used code is marked and
    can never be reused."""

    __tablename__ = "backup_codes"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"),
                     nullable=False, index=True)
    code_hash = Column(String, nullable=False, index=True)
    used_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=_now, nullable=False)


# ---------------------------------------------------------------------------
# Plan §8 — the 7 product tables.
# ---------------------------------------------------------------------------

# Project types (validated in Pydantic; kept as plain strings in the DB).
PROJECT_TYPES = ("website", "api", "desktop", "local", "service",
                 "automation", "other")
PROJECT_TIERS = ("free", "paid", "trial")


class Project(Base):
    """One registered project/service. `verified` means the live URL was
    confirmed real by a human or by a Batch 2 probe — never settable
    through the API."""

    __tablename__ = "projects"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"),
                     nullable=False, index=True)
    name = Column(String, nullable=False)
    slug = Column(String, nullable=False)
    description = Column(Text, nullable=False, default="")
    # website | api | desktop | local | service
    type = Column(String, nullable=False, default="website")
    live_url = Column(String, nullable=True)
    health_url = Column(String, nullable=True)
    repo_url = Column(String, nullable=True)
    host = Column(String, nullable=True)
    # Batch 6 quick links: where the owner manages this project.
    # Nullable — an unconfigured link is absent in the UI, never a
    # dead button. Set through the API like the other URLs.
    host_dashboard_url = Column(String, nullable=True)
    logs_url = Column(String, nullable=True)
    db_console_url = Column(String, nullable=True)
    check_interval_minutes = Column(Integer, nullable=False, default=5)
    # free | paid
    tier = Column(String, nullable=False, default="free")
    # True only when the live URL was confirmed real (seed script or
    # Batch 2 probe). False renders the honest "Unverified" tag.
    verified = Column(Boolean, nullable=False, default=False)
    verified_note = Column(Text, nullable=True)
    # True when the project runs only on the owner's laptop (e.g.
    # n8n): the poller never probes it — a stopped local process is
    # not a "down" project, and its stale failed checks are noise.
    # Set by the seed script / owner only, never through the API
    # (like `verified`). Redesign round 5.
    local_only = Column(Boolean, nullable=False, default=False)
    archived = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime, default=_now, nullable=False)
    updated_at = Column(DateTime, default=_now, onupdate=_now, nullable=False)

    __table_args__ = (
        UniqueConstraint("user_id", "slug"),
        Index("ix_projects_user_archived", "user_id", "archived"),
    )


class Integration(Base):
    """Per-project connection to Vercel / Render / GitHub / Neon.
    The API key is stored ENCRYPTED (see app.crypto); only the last 4
    characters live in plaintext. Batch 1 creates the table; the
    connections themselves are wired in Batch 5."""

    __tablename__ = "integrations"

    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"),
                        nullable=False, index=True)
    # vercel | render | github | generic | neon
    provider = Column(String, nullable=False)
    key_encrypted = Column(Text, nullable=True)
    key_last4 = Column(String, nullable=True)
    # Batch 5 sync state: the provider-side id (GitHub "owner/repo",
    # Render service id), when we last synced, how it went, and the
    # JSON snapshot the UI renders. Tokens never live here.
    external_id = Column(String, nullable=True)
    last_synced_at = Column(DateTime, nullable=True)
    last_status = Column(String, nullable=True)
    last_error = Column(Text, nullable=True)
    payload_json = Column(Text, nullable=True)
    # Batch 6: head commit sha at the last GitHub sync. The next
    # sync diffs against it to emit commit events exactly once.
    last_seen_sha = Column(String, nullable=True)
    created_at = Column(DateTime, default=_now, nullable=False)
    updated_at = Column(DateTime, default=_now, onupdate=_now, nullable=False)

    __table_args__ = (
        UniqueConstraint("project_id", "provider"),
    )


class Check(Base):
    """One health-check result (Batch 2 writes these; Batch 1 only
    creates the table). result: up | slow | down | cold-start |
    not_checked."""

    __tablename__ = "checks"

    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"),
                        nullable=False, index=True)
    status_code = Column(Integer, nullable=True)
    response_ms = Column(Integer, nullable=True)
    result = Column(String, nullable=False, default="not_checked")
    # Free-text detail: "Cold start - woke in 42.1s", or a truncated
    # transport error for a down result. Never a URL or a secret.
    note = Column(Text, nullable=True)
    checked_at = Column(DateTime, default=_now, nullable=False)

    __table_args__ = (
        Index("ix_checks_project_checked", "project_id", "checked_at"),
    )


class Incident(Base):
    """A down (or degraded) period — Batch 4 lifecycle.

    Opened by app.incidents.evaluate after 2 consecutive "down"
    checks (trigger "down") or 3 consecutive "slow" checks (trigger
    "slow"); a slow incident escalates to down in place. Status:
    open -> acknowledged -> resolved. Auto-resolve on recovery
    (resolution "recovered"); a human can resolve early
    (resolution "manual"). started_at is the first check of the
    qualifying run; duration_s is derived at close, never accepted
    from a client. Owner scoping goes through projects.user_id."""

    __tablename__ = "incidents"

    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"),
                        nullable=False, index=True)
    started_at = Column(DateTime, nullable=False)
    ended_at = Column(DateTime, nullable=True)
    duration_s = Column(Integer, nullable=True)
    summary = Column(Text, nullable=True)
    # open | acknowledged | resolved
    status = Column(String, nullable=False, default="open")
    # down | slow — what opened it (escalation rewrites slow -> down)
    trigger = Column(String, nullable=False, default="down")
    acknowledged_at = Column(DateTime, nullable=True)
    acknowledged_by = Column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True)
    # recovered | manual (NULL while active)
    resolution = Column(String, nullable=True)
    escalated_at = Column(DateTime, nullable=True)

    __table_args__ = (
        Index("ix_incidents_project_started", "project_id", "started_at"),
        Index("ix_incidents_status_started", "status", "started_at"),
    )


class Deploy(Base):
    """A deploy record synced from a host (Batch 5)."""

    __tablename__ = "deploys"

    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"),
                        nullable=False, index=True)
    provider = Column(String, nullable=False)
    status = Column(String, nullable=False)  # building | live | failed
    commit_sha = Column(String, nullable=True)
    commit_message = Column(String, nullable=True)
    deployed_at = Column(DateTime, nullable=True)
    duration_s = Column(Integer, nullable=True)
    # Provider-side deploy id; sync upserts on it (Batch 5).
    external_id = Column(String, nullable=True)
    created_at = Column(DateTime, default=_now, nullable=False)

    __table_args__ = (
        Index("ix_deploys_project_created", "project_id", "created_at"),
        UniqueConstraint("project_id", "provider", "external_id",
                         name="uq_deploys_project_provider_external"),
    )


class Action(Base):
    """Audit log for control actions (v1.5: redeploy / restart /
    rollback). The table exists from Batch 1; it is written from
    Batch 1.5 onward."""

    __tablename__ = "actions"

    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"),
                        nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"),
                     nullable=False, index=True)
    action = Column(String, nullable=False)  # redeploy | restart | rollback
    status = Column(String, nullable=False)  # started | ok | failed
    result = Column(Text, nullable=True)
    created_at = Column(DateTime, default=_now, nullable=False)


class ActivityEvent(Base):
    """One entry in the merged activity timeline (Batch 6).

    Written at observation time by app.activity emitters (incident
    lifecycle, deploy/commit sync, status transitions); read back
    newest-first with (occurred_at, id) cursor pagination. user_id
    is denormalised from the project so the timeline query never
    joins for scoping. ref_id points at the source row (incident /
    deploy / check id) when one exists; commits have none (they
    live in the GitHub snapshot, not a table).
    """

    __tablename__ = "activity_events"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"),
                     nullable=False)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"),
                        nullable=False)
    # incident_opened | incident_escalated | incident_resolved |
    # deploy_live | deploy_failed | commit |
    # status_down | status_slow | status_recovered
    kind = Column(String, nullable=False)
    title = Column(String, nullable=False)
    detail = Column(Text, nullable=True)
    ref_id = Column(Integer, nullable=True)
    occurred_at = Column(DateTime, nullable=False)
    created_at = Column(DateTime, default=_now, nullable=False)

    __table_args__ = (
        Index("ix_activity_user_occurred", "user_id", "occurred_at"),
        Index("ix_activity_project_occurred", "project_id", "occurred_at"),
    )


# ---------------------------------------------------------------------------
# Batch 7 — local agent (plan §7/§10).
# ---------------------------------------------------------------------------

class LocalAgent(Base):
    """A reporting agent on the owner's laptop (Batch 7).

    The laptop sits behind CGNAT with no public IP, so the backend
    cannot probe localhost services — the agent pushes reports
    instead. Auth is a bearer token: only its SHA-256 hash is
    stored, the raw token is shown to the owner exactly once at
    creation. `last_seen_at` drives the honest "laptop off" state:
    no report inside the stale window means the laptop is asleep
    or off — the services read grey, never down.
    """

    __tablename__ = "local_agents"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"),
                     nullable=False, index=True)
    name = Column(String, nullable=False)
    token_hash = Column(String, nullable=False, unique=True, index=True)
    hostname = Column(String, nullable=True)
    agent_version = Column(String, nullable=True)
    # Last host-stats snapshot from a report (disk/memory/uptime),
    # JSON text. Display data only — never used for status.
    last_host_json = Column(Text, nullable=True)
    last_seen_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=_now, nullable=False)


class LocalService(Base):
    """One localhost service an agent probes (Batch 7).

    Every service is bound to a Project (type "local",
    local_only=True): agent reports write ordinary Check rows for
    that project, so incidents, activity, uptime and the detail
    graph all work unchanged. The poller never probes the project
    (local_only); the agent is its only checker. `slug` is the
    stable key the agent's config uses.
    """

    __tablename__ = "local_services"

    id = Column(Integer, primary_key=True)
    agent_id = Column(Integer, ForeignKey("local_agents.id",
                                          ondelete="CASCADE"),
                      nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"),
                     nullable=False, index=True)
    project_id = Column(Integer, ForeignKey("projects.id",
                                            ondelete="CASCADE"),
                        nullable=False, unique=True, index=True)
    name = Column(String, nullable=False)
    slug = Column(String, nullable=False)
    # http | tcp
    kind = Column(String, nullable=False, default="http")
    host = Column(String, nullable=False, default="127.0.0.1")
    port = Column(Integer, nullable=False)
    # HTTP only: path probed (e.g. /healthz). TCP ignores it.
    path = Column(String, nullable=False, default="/")
    # HTTP only: exact status that means "up". NULL = the poller
    # rule (any status < 500 answered).
    expected_status = Column(Integer, nullable=True)
    slow_ms = Column(Integer, nullable=False, default=2000)
    enabled = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=_now, nullable=False)
    updated_at = Column(DateTime, default=_now, onupdate=_now,
                        nullable=False)

    __table_args__ = (
        UniqueConstraint("agent_id", "slug"),
    )


class CheckRollup(Base):
    """Hourly aggregate of purged check rows (Batch 8 retention).

    Raw checks are kept 35 days; older complete hours are rolled
    into one row per project+hour and the raw rows deleted, so the
    checks table stays bounded while 90-day uptime strips keep
    their history. ms_sum/ms_count preserve the average response
    time for the hour.
    """

    __tablename__ = "check_rollups"

    id = Column(Integer, primary_key=True)
    project_id = Column(Integer, ForeignKey("projects.id", ondelete="CASCADE"),
                        nullable=False, index=True)
    hour_start = Column(DateTime, nullable=False)
    up_count = Column(Integer, nullable=False, default=0)
    slow_count = Column(Integer, nullable=False, default=0)
    cold_count = Column(Integer, nullable=False, default=0)
    down_count = Column(Integer, nullable=False, default=0)
    ms_sum = Column(Integer, nullable=False, default=0)
    ms_count = Column(Integer, nullable=False, default=0)

    __table_args__ = (
        UniqueConstraint("project_id", "hour_start"),
        Index("ix_rollups_project_hour", "project_id", "hour_start"),
    )
