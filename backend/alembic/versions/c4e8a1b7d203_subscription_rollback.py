"""Track replaced subscription metadata for safe renewal refund rollbacks."""
from alembic import op
import sqlalchemy as sa

revision = "c4e8a1b7d203"
down_revision = "9f72b18de201"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("subscriptions", sa.Column("replaced_subscription_id", sa.String(36), nullable=True))
    op.add_column("subscriptions", sa.Column("replaced_plan_id", sa.String(32), nullable=True))
    op.add_column("subscriptions", sa.Column("replaced_period_end", sa.DateTime(timezone=True), nullable=True))


def downgrade():
    op.drop_column("subscriptions", "replaced_period_end")
    op.drop_column("subscriptions", "replaced_plan_id")
    op.drop_column("subscriptions", "replaced_subscription_id")
