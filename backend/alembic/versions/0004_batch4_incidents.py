"""Batch 4: incident lifecycle columns.

Batch 1 created the incidents table (started/ended/duration/
summary). Batch 4 gives incidents a lifecycle: status
(open/acknowledged/resolved), trigger (down/slow — what opened
it), acknowledgement stamps, resolution (recovered/manual), and
escalated_at for slow -> down escalation.

Same batch_alter_table pattern as 0002/0003 so SQLite (tests) and
Postgres (Neon) share one code path. Pre-existing rows (none are
expected — Batch 2 never wrote incidents) are backfilled honestly:
a row with ended_at is resolved/recovered, anything else is open.
"""
import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("incidents") as batch_op:
        batch_op.add_column(
            sa.Column("status", sa.String(), nullable=False,
                      server_default="open"))
        batch_op.add_column(
            sa.Column("trigger", sa.String(), nullable=False,
                      server_default="down"))
        batch_op.add_column(
            sa.Column("acknowledged_at", sa.DateTime(), nullable=True))
        batch_op.add_column(
            sa.Column("acknowledged_by", sa.Integer(), nullable=True))
        batch_op.add_column(
            sa.Column("resolution", sa.String(), nullable=True))
        batch_op.add_column(
            sa.Column("escalated_at", sa.DateTime(), nullable=True))
        batch_op.create_foreign_key(
            "fk_incidents_acknowledged_by_users",
            "users", ["acknowledged_by"], ["id"],
            ondelete="SET NULL")
        batch_op.create_index(
            "ix_incidents_status_started", ["status", "started_at"])
    # Honest backfill for any pre-Batch-4 rows.
    op.execute(
        "UPDATE incidents SET status = 'resolved', "
        "resolution = 'recovered' WHERE ended_at IS NOT NULL")


def downgrade() -> None:
    with op.batch_alter_table("incidents") as batch_op:
        batch_op.drop_index("ix_incidents_status_started")
        batch_op.drop_constraint(
            "fk_incidents_acknowledged_by_users", type_="foreignkey")
        batch_op.drop_column("escalated_at")
        batch_op.drop_column("resolution")
        batch_op.drop_column("acknowledged_by")
        batch_op.drop_column("acknowledged_at")
        batch_op.drop_column("trigger")
        batch_op.drop_column("status")
