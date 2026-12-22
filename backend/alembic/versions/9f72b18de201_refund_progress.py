"""Track confirmed partial refunds and pending gateway references."""
from alembic import op
import sqlalchemy as sa

revision = "9f72b18de201"
down_revision = "413bf5321211"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("payments", sa.Column("refunded_amount", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("payments", sa.Column("pending_refund", sa.String(100)))
    op.execute("UPDATE payments SET refunded_amount = amount WHERE payment_status = 'REFUNDED'")


def downgrade():
    op.drop_column("payments", "pending_refund")
    op.drop_column("payments", "refunded_amount")
