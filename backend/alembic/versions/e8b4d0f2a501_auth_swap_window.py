"""Add rolling 24h device swap counter to access_state."""
from alembic import op
import sqlalchemy as sa

revision = "e8b4d0f2a501"
down_revision = "d7a3c9e1f402"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("access_state", sa.Column("swaps_since", sa.DateTime(timezone=True), nullable=True))
    op.add_column("access_state", sa.Column("swaps_count", sa.Integer(), nullable=False, server_default="0"))


def downgrade():
    op.drop_column("access_state", "swaps_count")
    op.drop_column("access_state", "swaps_since")
