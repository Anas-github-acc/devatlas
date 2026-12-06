"""Batch 7: local agent.

Schema:
- local_agents: one row per reporting agent on the owner's
  laptop. Only the SHA-256 hash of the bearer token is stored.
- local_services: localhost services an agent probes, each bound
  to a Project (type "local", local_only=True) so agent reports
  write ordinary Check rows and the incident/activity/uptime
  engines work unchanged.

No backfill: agent monitoring starts with the first report.
Existing local_only projects keep their plain "Local only" state
until the owner links a service to them.
"""
from alembic import op
import sqlalchemy as sa

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "local_agents",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(),
                  sa.ForeignKey("users.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("token_hash", sa.String(), nullable=False),
        sa.Column("hostname", sa.String(), nullable=True),
        sa.Column("agent_version", sa.String(), nullable=True),
        sa.Column("last_host_json", sa.Text(), nullable=True),
        sa.Column("last_seen_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(),
                  server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_local_agents_user_id", "local_agents",
                    ["user_id"])
    op.create_index("ix_local_agents_token_hash", "local_agents",
                    ["token_hash"], unique=True)

    op.create_table(
        "local_services",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("agent_id", sa.Integer(),
                  sa.ForeignKey("local_agents.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("user_id", sa.Integer(),
                  sa.ForeignKey("users.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("project_id", sa.Integer(),
                  sa.ForeignKey("projects.id", ondelete="CASCADE"),
                  nullable=False),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("slug", sa.String(), nullable=False),
        sa.Column("kind", sa.String(), nullable=False,
                  server_default="http"),
        sa.Column("host", sa.String(), nullable=False,
                  server_default="127.0.0.1"),
        sa.Column("port", sa.Integer(), nullable=False),
        sa.Column("path", sa.String(), nullable=False,
                  server_default="/"),
        sa.Column("expected_status", sa.Integer(), nullable=True),
        sa.Column("slow_ms", sa.Integer(), nullable=False,
                  server_default="2000"),
        sa.Column("enabled", sa.Boolean(), nullable=False,
                  server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(),
                  server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(),
                  server_default=sa.func.now(), nullable=False),
        sa.UniqueConstraint("agent_id", "slug"),
    )
    op.create_index("ix_local_services_agent_id", "local_services",
                    ["agent_id"])
    op.create_index("ix_local_services_user_id", "local_services",
                    ["user_id"])
    op.create_index("ix_local_services_project_id", "local_services",
                    ["project_id"], unique=True)


def downgrade() -> None:
    op.drop_index("ix_local_services_project_id",
                  table_name="local_services")
    op.drop_index("ix_local_services_user_id",
                  table_name="local_services")
    op.drop_index("ix_local_services_agent_id",
                  table_name="local_services")
    op.drop_table("local_services")
    op.drop_index("ix_local_agents_token_hash",
                  table_name="local_agents")
    op.drop_index("ix_local_agents_user_id",
                  table_name="local_agents")
    op.drop_table("local_agents")
