"""Batch 2: align checks/incidents with models.py + check notes.

Batch 1 drift (found by Batch 2, because Batch 2 is the first code
that writes these tables): migration 0001 created `checks.status`
while models.Check expects `result`, and `incidents` as
opened_at/resolved_at/status while models.Incident expects
started_at/ended_at/duration_s. Both tables were empty (Batch 1
never wrote a row), so the renames lose no data.

Also adds `checks.note` (cold-start story / truncated failure
detail) and the composite indexes the models declare.

All column changes use explicit `batch_alter_table` blocks: the
plain `op.alter_column` nullability change compiles to
`ALTER TABLE ... ALTER COLUMN ...`, which SQLite does not support
(proved by a failed first attempt), and SQLite's native DROP
COLUMN refuses while an index references the column — so
`ix_incidents_status` is dropped before the batch block.
"""
import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # checks: status -> result, + note.
    with op.batch_alter_table("checks") as batch_op:
        batch_op.alter_column(
            "status", new_column_name="result",
            existing_type=sa.String(length=20))
        batch_op.add_column(sa.Column("note", sa.Text(), nullable=True))
    op.create_index("ix_checks_project_checked", "checks",
                    ["project_id", "checked_at"], unique=False)

    # 0001 indexed incidents.status — drop that index before the
    # batch rebuild drops the column itself.
    op.drop_index("ix_incidents_status", table_name="incidents")
    # incidents: opened_at -> started_at, resolved_at -> ended_at,
    # + duration_s, drop the Batch 1 "status" column (the model has
    # no status — open/closed is derived from ended_at), summary
    # becomes nullable like the model.
    with op.batch_alter_table("incidents") as batch_op:
        batch_op.alter_column(
            "opened_at", new_column_name="started_at",
            existing_type=sa.DateTime())
        batch_op.alter_column(
            "resolved_at", new_column_name="ended_at",
            existing_type=sa.DateTime())
        batch_op.add_column(
            sa.Column("duration_s", sa.Integer(), nullable=True))
        batch_op.drop_column("status")
        batch_op.alter_column("summary", existing_type=sa.Text(),
                              nullable=True)
    op.create_index("ix_incidents_project_started", "incidents",
                    ["project_id", "started_at"], unique=False)


def downgrade() -> None:
    # Assumes incidents is empty (true: no batch has written one yet).
    op.drop_index("ix_incidents_project_started", table_name="incidents")
    with op.batch_alter_table("incidents") as batch_op:
        batch_op.alter_column("summary", existing_type=sa.Text(),
                              nullable=False)
        batch_op.add_column(sa.Column(
            "status", sa.String(length=20),
            server_default=sa.text("'open'"), nullable=False))
        batch_op.drop_column("duration_s")
        batch_op.alter_column("ended_at", new_column_name="resolved_at",
                              existing_type=sa.DateTime())
        batch_op.alter_column("started_at", new_column_name="opened_at",
                              existing_type=sa.DateTime())
    op.create_index("ix_incidents_status", "incidents", ["status"],
                    unique=False)

    op.drop_index("ix_checks_project_checked", table_name="checks")
    with op.batch_alter_table("checks") as batch_op:
        batch_op.drop_column("note")
        batch_op.alter_column("result", new_column_name="status",
                              existing_type=sa.String(length=20))
