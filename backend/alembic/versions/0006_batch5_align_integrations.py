"""Batch 5: align integrations/deploys tables with the models.

Migration 0001 created these tables in an early shape (integrations
keyed by user with token_* columns; deploys with a url column) and
models.py was later written to the intended shape (key_* columns,
per-project uniqueness, deploy commit/duration fields). Nothing
queried either table until Batch 5, so the drift never surfaced.
This migration brings the database to the models' shape. Both
tables are empty in production (never written before Batch 5), so
the renames/drops lose nothing.
"""
from alembic import op
import sqlalchemy as sa

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.drop_index("ix_integrations_user_id", table_name="integrations")
    with op.batch_alter_table("integrations") as batch:
        batch.alter_column("token_encrypted", new_column_name="key_encrypted")
        batch.alter_column("token_last4", new_column_name="key_last4")
        batch.drop_column("user_id")
        batch.drop_column("display_name")
        batch.alter_column("project_id", nullable=False)
        batch.create_unique_constraint(
            "uq_integrations_project_provider", ["project_id", "provider"]
        )

    op.drop_index("ix_deploys_deployed_at", table_name="deploys")
    with op.batch_alter_table("deploys") as batch:
        batch.drop_column("url")
        batch.add_column(sa.Column("commit_message", sa.String(), nullable=True))
        batch.add_column(sa.Column("duration_s", sa.Integer(), nullable=True))
        batch.add_column(
            sa.Column("created_at", sa.DateTime(),
                      server_default=sa.func.now(), nullable=False)
        )
        batch.alter_column("deployed_at", nullable=True)
    op.create_index(
        "ix_deploys_project_created", "deploys", ["project_id", "created_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_deploys_project_created", table_name="deploys")
    with op.batch_alter_table("deploys") as batch:
        batch.alter_column("deployed_at", nullable=False)
        batch.drop_column("created_at")
        batch.drop_column("duration_s")
        batch.drop_column("commit_message")
        batch.add_column(sa.Column("url", sa.String(length=2048), nullable=True))
    op.create_index("ix_deploys_deployed_at", "deploys", ["deployed_at"])

    with op.batch_alter_table("integrations") as batch:
        batch.drop_constraint("uq_integrations_project_provider", type_="unique")
        batch.alter_column("project_id", nullable=True)
        batch.add_column(
            sa.Column("display_name", sa.String(length=200),
                      server_default="", nullable=False)
        )
        batch.add_column(sa.Column("user_id", sa.Integer(), nullable=True))
        batch.alter_column("key_last4", new_column_name="token_last4")
        batch.alter_column("key_encrypted", new_column_name="token_encrypted")
    op.create_index("ix_integrations_user_id", "integrations", ["user_id"])
