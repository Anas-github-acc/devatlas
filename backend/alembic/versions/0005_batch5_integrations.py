"""Batch 5: integration sync state + deploy external ids.

integrations gains the sync bookkeeping (external id, last sync,
status, error, JSON snapshot); deploys gains external_id so Render
syncs upsert instead of duplicating.
"""
from alembic import op
import sqlalchemy as sa

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("integrations") as batch:
        batch.add_column(sa.Column("external_id", sa.String(), nullable=True))
        batch.add_column(sa.Column("last_synced_at", sa.DateTime(), nullable=True))
        batch.add_column(sa.Column("last_status", sa.String(), nullable=True))
        batch.add_column(sa.Column("last_error", sa.Text(), nullable=True))
        batch.add_column(sa.Column("payload_json", sa.Text(), nullable=True))
    with op.batch_alter_table("deploys") as batch:
        batch.add_column(sa.Column("external_id", sa.String(), nullable=True))
        batch.create_unique_constraint(
            "uq_deploys_project_provider_external",
            ["project_id", "provider", "external_id"],
        )


def downgrade() -> None:
    with op.batch_alter_table("deploys") as batch:
        batch.drop_constraint(
            "uq_deploys_project_provider_external", type_="unique"
        )
        batch.drop_column("external_id")
    with op.batch_alter_table("integrations") as batch:
        batch.drop_column("payload_json")
        batch.drop_column("last_error")
        batch.drop_column("last_status")
        batch.drop_column("last_synced_at")
        batch.drop_column("external_id")
