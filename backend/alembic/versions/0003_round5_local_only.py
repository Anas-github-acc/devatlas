"""Redesign round 5: projects.local_only.

n8n-master runs only on the owner's laptop; the poller kept probing
its localhost URL and recording failures, so the dashboard showed it
Down with 25 failed checks — noise, not signal. A local-only
project is never polled and renders "Local only" instead.

Same pattern as 0002: the batch block, because SQLite (tests) does
not support plain ALTER TABLE ... ADD COLUMN with a non-constant
default the way Postgres does, and the batch rebuild keeps both
backends on one code path. server_default FALSE backfills the
existing rows; the model default (False) rules for new rows.
"""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("projects") as batch_op:
        batch_op.add_column(
            sa.Column("local_only", sa.Boolean(), nullable=False,
                      server_default=sa.false()))


def downgrade() -> None:
    with op.batch_alter_table("projects") as batch_op:
        batch_op.drop_column("local_only")
