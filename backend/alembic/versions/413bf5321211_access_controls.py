"""Account leases, device approvals and personal rewards."""
from alembic import op
import sqlalchemy as sa

revision = "413bf5321211"
down_revision = "429b8e7fe288"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "access_state",
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        *(sa.Column(k, sa.DateTime(timezone=True)) for k in (
            "core_start", "lease_until", "replacement_after", "strikes_since", "hold_until")),
        *(sa.Column(k, sa.Integer(), nullable=False, server_default="0") for k in (
            "core_used", "strikes")),
        sa.Column("lease", sa.String(36)),
        sa.Column("last_attempt", sa.String(64)),
        sa.Column("claim_id", sa.String(32), unique=True),
        sa.Column("reward", sa.String(32), unique=True),
        sa.Column("reward_order", sa.String(100)),
    )
    op.create_table(
        "installation_keys",
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("device_id", sa.String(64), primary_key=True),
        sa.Column("public_key", sa.String(128), nullable=False),
        sa.Column("approval_hash", sa.String(64), unique=True),
        sa.Column("expires", sa.DateTime(timezone=True)),
        sa.Column("approved", sa.Boolean(), nullable=False),
        sa.Column("last_stamp", sa.String(16), nullable=False),
    )


def downgrade():
    op.drop_table("installation_keys")
    op.drop_table("access_state")
