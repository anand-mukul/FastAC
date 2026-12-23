"""Add immutable credit ledger, rolling AutoPilot window, and updated launch plan limits."""
import json
from alembic import op
import sqlalchemy as sa

revision = "d7a3c9e1f402"
down_revision = "c4e8a1b7d203"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("access_state", sa.Column("auto_start", sa.DateTime(timezone=True), nullable=True))
    op.add_column("access_state", sa.Column("auto_used", sa.Integer(), nullable=False, server_default="0"))
    op.add_column("payments", sa.Column("credit_amount", sa.Integer(), nullable=False, server_default="0"))
    op.create_table(
        "credit_ledger",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("delta", sa.Integer(), nullable=False),
        sa.Column("entry_type", sa.String(24), nullable=False),
        sa.Column("payment_id", sa.String(36), sa.ForeignKey("payments.id", ondelete="SET NULL"), nullable=True, index=True),
        sa.Column("idempotency_key", sa.String(100), nullable=False, unique=True),
        sa.Column("note", sa.String(200), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("delta != 0", name="ck_credit_ledger_delta_nonzero"),
    )

    conn = op.get_bind()
    conn.execute(
        sa.text(
            "UPDATE plans SET ai_usage_limit = 3, description = :desc WHERE id = 'FREE'"
        ),
        {"desc": "Standard tier • 3 reliable requests/day on 1 device · copy-paste"},
    )
    auto_features = json.dumps([
        "analyze",
        "explain",
        "generate",
        "optimize",
        "fix",
        "autopilot",
        "one_click_insert",
        "project_intelligence",
    ])
    conn.execute(
        sa.text(
            "UPDATE plans SET ai_usage_limit = 200, description = :desc, feature_entitlements = :feat "
            "WHERE id = 'PLAN_AUTOPILOT_PASS'"
        ),
        {
            "desc": "Weekly Pass • Max reasoning tier, 200 requests per 7-day pass, multi-file edits",
            "feat": auto_features,
        },
    )


def downgrade():
    op.drop_table("credit_ledger")
    op.drop_column("payments", "credit_amount")
    op.drop_column("access_state", "auto_used")
    op.drop_column("access_state", "auto_start")
