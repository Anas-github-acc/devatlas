"""Batch 6: project detail + activity timeline.

Schema:
- projects gains the three quick-link URLs the detail page renders
  (host dashboard, logs, DB console). Nullable: an unconfigured
  link is absent in the UI, never a dead button.
- integrations gains last_seen_sha — the GitHub sync diffs the
  newest commits against it to emit commit events exactly once.
- activity_events: the merged "what changed" stream (see
  app.activity). Written at observation time from now on.

Backfill (history that already exists as rows):
- incidents -> incident_opened (+ incident_escalated when
  escalated_at is set, + incident_resolved when ended).
- deploys with a terminal status -> deploy_live / deploy_failed.
- check-stream group transitions -> status_down / status_slow /
  status_recovered (same grouping as app.activity.result_group).
- integrations.last_seen_sha seeded from the stored GitHub
  snapshot's last_commit sha. No commit events are backfilled:
  only the last commit was stored before Batch 6, so older pushes
  cannot be reconstructed honestly.

Titles here duplicate app.activity's emitters on purpose —
migrations must not import app code that may change later.
"""
import json
from datetime import datetime, timezone

from alembic import op
import sqlalchemy as sa

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def _fmt_duration(seconds) -> str:
    """Same wording as app.activity.format_duration_s."""
    seconds = max(0, int(seconds))
    if seconds < 60:
        return f"{seconds} s"
    minutes, secs = divmod(seconds, 60)
    if minutes < 60:
        return f"{minutes} m {secs} s" if secs else f"{minutes} m"
    hours, minutes = divmod(minutes, 60)
    if hours < 48:
        return f"{hours} h {minutes} m" if minutes else f"{hours} h"
    days, hours = divmod(hours, 24)
    return f"{days} d {hours} h" if hours else f"{days} d"


def _group(result):
    if result in ("up", "cold-start"):
        return "ok"
    if result == "slow":
        return "slow"
    if result == "down":
        return "down"
    return None


def _as_dt(value):
    """SQLite hands back strings for DateTime columns in raw core
    selects on some drivers; normalise to naive-UTC datetime."""
    if value is None or isinstance(value, datetime):
        return value
    dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if dt.tzinfo is not None:
        dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
    return dt


def upgrade() -> None:
    with op.batch_alter_table("projects") as batch:
        batch.add_column(sa.Column("host_dashboard_url", sa.String(),
                                   nullable=True))
        batch.add_column(sa.Column("logs_url", sa.String(),
                                   nullable=True))
        batch.add_column(sa.Column("db_console_url", sa.String(),
                                   nullable=True))

    with op.batch_alter_table("integrations") as batch:
        batch.add_column(sa.Column("last_seen_sha", sa.String(),
                                   nullable=True))

    op.create_table(
        "activity_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(),
                  sa.ForeignKey("users.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("project_id", sa.Integer(),
                  sa.ForeignKey("projects.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("kind", sa.String(), nullable=False),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("detail", sa.Text(), nullable=True),
        sa.Column("ref_id", sa.Integer(), nullable=True),
        sa.Column("occurred_at", sa.DateTime(), nullable=False),
        sa.Column("created_at", sa.DateTime(),
                  server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_activity_user_occurred", "activity_events",
                    ["user_id", "occurred_at"])
    op.create_index("ix_activity_project_occurred", "activity_events",
                    ["project_id", "occurred_at"])

    _backfill()


def _backfill() -> None:
    bind = op.get_bind()
    meta = sa.MetaData()
    projects = sa.Table(
        "projects", meta,
        sa.Column("id", sa.Integer), sa.Column("user_id", sa.Integer),
        sa.Column("name", sa.String))
    incidents = sa.Table(
        "incidents", meta,
        sa.Column("id", sa.Integer), sa.Column("project_id", sa.Integer),
        sa.Column("started_at", sa.DateTime),
        sa.Column("ended_at", sa.DateTime),
        sa.Column("duration_s", sa.Integer),
        sa.Column("summary", sa.Text), sa.Column("status", sa.String),
        sa.Column("trigger", sa.String),
        sa.Column("resolution", sa.String),
        sa.Column("escalated_at", sa.DateTime))
    deploys = sa.Table(
        "deploys", meta,
        sa.Column("id", sa.Integer), sa.Column("project_id", sa.Integer),
        sa.Column("status", sa.String),
        sa.Column("commit_message", sa.String),
        sa.Column("deployed_at", sa.DateTime),
        sa.Column("created_at", sa.DateTime))
    checks = sa.Table(
        "checks", meta,
        sa.Column("id", sa.Integer), sa.Column("project_id", sa.Integer),
        sa.Column("status_code", sa.Integer),
        sa.Column("response_ms", sa.Integer),
        sa.Column("result", sa.String), sa.Column("note", sa.Text),
        sa.Column("checked_at", sa.DateTime))
    integrations = sa.Table(
        "integrations", meta,
        sa.Column("id", sa.Integer), sa.Column("provider", sa.String),
        sa.Column("payload_json", sa.Text),
        sa.Column("last_seen_sha", sa.String))
    events = sa.Table(
        "activity_events", meta,
        sa.Column("user_id", sa.Integer),
        sa.Column("project_id", sa.Integer),
        sa.Column("kind", sa.String), sa.Column("title", sa.String),
        sa.Column("detail", sa.Text), sa.Column("ref_id", sa.Integer),
        sa.Column("occurred_at", sa.DateTime))

    project_rows = {r.id: r for r in bind.execute(
        sa.select(projects)).fetchall()}
    pending = []

    def add(project_id, kind, title, detail, ref_id, occurred_at):
        project = project_rows.get(project_id)
        occurred_at = _as_dt(occurred_at)
        if project is None or occurred_at is None:
            return
        pending.append({
            "user_id": project.user_id, "project_id": project_id,
            "kind": kind, "title": title[:300],
            "detail": detail[:500] if detail else None,
            "ref_id": ref_id, "occurred_at": occurred_at,
        })

    # Incidents: opened / escalated / resolved.
    for inc in bind.execute(sa.select(incidents)).fetchall():
        project = project_rows.get(inc.project_id)
        if project is None:
            continue
        title = (f"{project.name} went down" if inc.trigger == "down"
                 else f"{project.name} is slow")
        add(inc.project_id, "incident_opened", title, inc.summary,
            inc.id, inc.started_at)
        if inc.escalated_at is not None:
            add(inc.project_id, "incident_escalated",
                f"{project.name} escalated to down", inc.summary,
                inc.id, inc.escalated_at)
        if inc.ended_at is not None:
            title = (f"{project.name} incident resolved"
                     if inc.resolution == "manual"
                     else f"{project.name} recovered")
            detail = (f"Lasted {_fmt_duration(inc.duration_s)}"
                      if inc.duration_s is not None else None)
            add(inc.project_id, "incident_resolved", title, detail,
                inc.id, inc.ended_at)

    # Deploys with a terminal status.
    for dep in bind.execute(sa.select(deploys)).fetchall():
        project = project_rows.get(dep.project_id)
        if project is None:
            continue
        if dep.status == "live":
            add(dep.project_id, "deploy_live",
                f"{project.name} deployed", dep.commit_message,
                dep.id, dep.deployed_at or dep.created_at)
        elif dep.status == "failed":
            add(dep.project_id, "deploy_failed",
                f"{project.name} deploy failed", dep.commit_message,
                dep.id, dep.deployed_at or dep.created_at)

    # Check-stream transitions, per project, oldest first.
    rows = bind.execute(
        sa.select(checks).order_by(checks.c.project_id,
                                   checks.c.checked_at,
                                   checks.c.id)).fetchall()
    prev_group = {}
    for row in rows:
        project = project_rows.get(row.project_id)
        if project is None:
            continue
        cur = _group(row.result)
        prev = prev_group.get(row.project_id)
        if cur is not None:
            prev_group[row.project_id] = cur
        if prev is None or cur is None or prev == cur:
            continue
        if cur == "down":
            detail = (f"HTTP {row.status_code}" if row.status_code
                      else (row.note or "no response"))
            add(row.project_id, "status_down",
                f"{project.name} check failed", detail,
                row.id, row.checked_at)
        elif cur == "slow":
            detail = (f"{row.response_ms} ms"
                      if row.response_ms is not None else None)
            add(row.project_id, "status_slow",
                f"{project.name} responding slowly", detail,
                row.id, row.checked_at)
        else:
            detail = (f"{row.response_ms} ms"
                      if row.response_ms is not None else None)
            add(row.project_id, "status_recovered",
                f"{project.name} responding again", detail,
                row.id, row.checked_at)

    if pending:
        # Oldest first so ids roughly follow time (the read path
        # orders by (occurred_at, id) regardless).
        pending.sort(key=lambda e: e["occurred_at"])
        bind.execute(sa.insert(events), pending)

    # Seed last_seen_sha from the stored GitHub snapshot.
    for row in bind.execute(sa.select(integrations)).fetchall():
        if row.provider != "github" or not row.payload_json:
            continue
        try:
            payload = json.loads(row.payload_json)
            sha = (payload.get("last_commit") or {}).get("sha")
        except (ValueError, AttributeError):
            sha = None
        if sha:
            bind.execute(
                sa.update(integrations)
                .where(integrations.c.id == row.id)
                .values(last_seen_sha=sha))


def downgrade() -> None:
    op.drop_index("ix_activity_project_occurred",
                  table_name="activity_events")
    op.drop_index("ix_activity_user_occurred",
                  table_name="activity_events")
    op.drop_table("activity_events")
    with op.batch_alter_table("integrations") as batch:
        batch.drop_column("last_seen_sha")
    with op.batch_alter_table("projects") as batch:
        batch.drop_column("db_console_url")
        batch.drop_column("logs_url")
        batch.drop_column("host_dashboard_url")
