"""Batch 8: flap-damping user settings + check rollups.

Revision ID: 0009
Revises: 0008
"""
import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("flap_damping_enabled", sa.Boolean(), nullable=False,
                  server_default=sa.false()),
    )
    op.add_column(
        "users",
        sa.Column("flap_confirm_checks", sa.Integer(), nullable=False,
                  server_default="2"),
    )
    op.create_table(
        "check_rollups",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("project_id", sa.Integer(),
                  sa.ForeignKey("projects.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("hour_start", sa.DateTime(), nullable=False),
        sa.Column("up_count", sa.Integer(), nullable=False,
                  server_default="0"),
        sa.Column("slow_count", sa.Integer(), nullable=False,
                  server_default="0"),
        sa.Column("cold_count", sa.Integer(), nullable=False,
                  server_default="0"),
        sa.Column("down_count", sa.Integer(), nullable=False,
                  server_default="0"),
        sa.Column("ms_sum", sa.Integer(), nullable=False,
                  server_default="0"),
        sa.Column("ms_count", sa.Integer(), nullable=False,
                  server_default="0"),
        sa.UniqueConstraint("project_id", "hour_start"),
    )
    op.create_index("ix_check_rollups_project_id", "check_rollups",
                    ["project_id"])
    op.create_index("ix_rollups_project_hour", "check_rollups",
                    ["project_id", "hour_start"])


def downgrade() -> None:
    op.drop_index("ix_rollups_project_hour", table_name="check_rollups")
    op.drop_index("ix_check_rollups_project_id", table_name="check_rollups")
    op.drop_table("check_rollups")
    op.drop_column("users", "flap_confirm_checks")
    op.drop_column("users", "flap_damping_enabled")
