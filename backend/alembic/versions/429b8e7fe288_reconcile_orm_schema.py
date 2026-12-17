"""reconcile_orm_schema

Revision ID: 429b8e7fe288
Revises: f912384a56c0
Create Date: 2026-12-11 10:04:51.003069

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '429b8e7fe288'
down_revision: Union[str, Sequence[str], None] = 'f912384a56c0'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


_ENUM_SPECS = [
    ('project_index_status_enum', ('QUEUED', 'INDEXING', 'COMPLETED', 'FAILED', 'CANCELLED')),
    ('patch_status_enum', ('PROPOSED', 'APPROVED', 'APPLIED', 'REJECTED', 'ROLLED_BACK')),
    ('repair_workflow_status_enum', ('ACTIVE', 'PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED')),
    ('feature_request_status_enum', ('NEW', 'UNDER_REVIEW', 'PLANNED', 'IN_PROGRESS', 'COMPLETED', 'DECLINED', 'DUPLICATE', 'ON_HOLD')),
    ('payment_status_enum', ('CREATED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUNDED')),
    ('billing_interval_enum', ('LIFETIME', 'DAY', 'WEEK', 'MONTH')),
    ('security_severity_enum', ('INFO', 'WARNING', 'CRITICAL')),
    ('subscription_status_enum', ('ACTIVE', 'PAST_DUE', 'CANCELLED', 'HALTED', 'EXPIRED')),
    ('support_category_enum', ('ACCOUNT_ACCESS', 'BILLING_PAYMENT', 'AI_FUNCTIONALITY', 'EDITOR_INTEGRATION', 'PROJECT_INTELLIGENCE', 'BUG_REPORT', 'GENERAL_SUPPORT')),
    ('ticket_priority_enum', ('LOW', 'NORMAL', 'HIGH', 'URGENT')),
    ('ticket_status_enum', ('OPEN', 'IN_PROGRESS', 'WAITING_FOR_USER', 'WAITING_FOR_SUPPORT', 'RESOLVED', 'CLOSED')),
    ('device_status_enum', ('ACTIVE', 'REVOKED')),
    ('feedback_status_enum', ('NEW', 'REVIEW_IN_PROGRESS', 'RESOLVED', 'ARCHIVED')),
    ('session_status_enum', ('ACTIVE', 'EXPIRED', 'REVOKED')),
    ('auth_provider_enum', ('LOCAL', 'GOOGLE')),
    ('account_status_enum', ('ACTIVE', 'SUSPENDED', 'DISABLED')),
    ('webhook_processing_status_enum', ('RECEIVED', 'PROCESSED', 'FAILED', 'IGNORED')),
]


def _alter_varchar_to_enum(
    table_name: str,
    col_name: str,
    existing_len: int,
    enum_name: str,
    enum_values: tuple[str, ...],
    is_pg: bool,
    existing_server_default=None,
) -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    cols = {c['name']: c for c in insp.get_columns(table_name)}
    col_info = cols.get(col_name)
    if not col_info:
        return
    if isinstance(col_info['type'], sa.Enum) and not is_pg:
        return
    if is_pg and isinstance(col_info['type'], sa.Enum):
        return

    op.execute(sa.text(f"UPDATE {table_name} SET {col_name} = UPPER({col_name}) WHERE {col_name} IS NOT NULL"))

    enum_type = sa.Enum(*enum_values, name=enum_name, create_type=False)
    kwargs = {}
    if is_pg:
        kwargs["postgresql_using"] = f"{col_name}::{enum_name}"

    with op.batch_alter_table(table_name, schema=None) as batch_op:
        if existing_server_default is not None and is_pg:
            batch_op.alter_column(col_name, existing_type=sa.VARCHAR(length=existing_len), server_default=None, existing_nullable=False)
        batch_op.alter_column(
            col_name,
            existing_type=sa.VARCHAR(length=existing_len),
            type_=enum_type,
            existing_nullable=False,
            **kwargs,
        )
        if existing_server_default is not None and is_pg:
            new_default = "'NEW'" if enum_name == "feedback_status_enum" else None
            if new_default:
                batch_op.alter_column(col_name, existing_type=enum_type, server_default=sa.text(new_default), existing_nullable=False)


def _ensure_index(bind, table_name: str, index_name: str, columns: list[str], unique: bool = False) -> None:
    insp = sa.inspect(bind)
    existing = {idx['name'] for idx in insp.get_indexes(table_name)}
    if index_name not in existing:
        op.create_index(index_name, table_name, columns, unique=unique)


def upgrade() -> None:
    """Reconcile ORM schema across project intelligence, auth, analytics, and payments."""
    bind = op.get_bind()
    is_pg = bind.dialect.name == 'postgresql'
    insp = sa.inspect(bind)
    existing_tables = set(insp.get_table_names())

    for enum_name, enum_values in _ENUM_SPECS:
        sa.Enum(*enum_values, name=enum_name).create(bind, checkfirst=True)

    if is_pg:
        with op.get_context().autocommit_block():
            for role_val in ('USER', 'AUDITOR', 'SUPPORT_AGENT', 'FINANCE_OPS', 'ADMIN'):
                op.execute(sa.text(f"ALTER TYPE user_role_enum ADD VALUE IF NOT EXISTS '{role_val}'"))

    # Project Intelligence Tables
    if 'projects' not in existing_tables:
        op.create_table(
            'projects',
            sa.Column('id', sa.String(length=36), nullable=False),
            sa.Column('user_id', sa.String(length=36), nullable=False),
            sa.Column('name', sa.String(length=100), nullable=False),
            sa.Column('description', sa.String(length=500), nullable=True),
            sa.Column('framework', sa.String(length=50), nullable=False),
            sa.Column('primary_language', sa.String(length=50), nullable=False),
            sa.Column('build_tool', sa.String(length=500), nullable=True),
            sa.Column('root_path', sa.String(length=500), nullable=True),
            sa.Column('is_active', sa.Boolean(), nullable=False),
            sa.Column('indexed_file_count', sa.Integer(), nullable=False),
            sa.Column('total_file_count', sa.Integer(), nullable=False),
            sa.Column('last_indexed_at', sa.DateTime(timezone=True), nullable=True),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
            sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
            sa.PrimaryKeyConstraint('id'),
        )
    _ensure_index(bind, 'projects', op.f('ix_projects_user_id'), ['user_id'], unique=False)

    if 'project_dependencies' not in existing_tables:
        op.create_table(
            'project_dependencies',
            sa.Column('id', sa.String(length=36), nullable=False),
            sa.Column('project_id', sa.String(length=36), nullable=False),
            sa.Column('source_symbol_name', sa.String(length=200), nullable=False),
            sa.Column('target_symbol_name', sa.String(length=200), nullable=False),
            sa.Column('source_file_path', sa.String(length=500), nullable=False),
            sa.Column('target_file_path', sa.String(length=500), nullable=True),
            sa.Column('relation_type', sa.String(length=50), nullable=False),
            sa.Column('confidence', sa.String(length=20), nullable=False),
            sa.Column('line_number', sa.Integer(), nullable=True),
            sa.Column('metadata_json', sa.Text(), nullable=True),
            sa.ForeignKeyConstraint(['project_id'], ['projects.id'], ondelete='CASCADE'),
            sa.PrimaryKeyConstraint('id'),
        )
    _ensure_index(bind, 'project_dependencies', op.f('ix_project_dependencies_project_id'), ['project_id'], unique=False)

    if 'project_files' not in existing_tables:
        op.create_table(
            'project_files',
            sa.Column('id', sa.String(length=36), nullable=False),
            sa.Column('project_id', sa.String(length=36), nullable=False),
            sa.Column('file_path', sa.String(length=500), nullable=False),
            sa.Column('file_name', sa.String(length=200), nullable=False),
            sa.Column('file_extension', sa.String(length=20), nullable=False),
            sa.Column('language', sa.String(length=50), nullable=False),
            sa.Column('content_hash', sa.String(length=64), nullable=False),
            sa.Column('size_bytes', sa.Integer(), nullable=False),
            sa.Column('line_count', sa.Integer(), nullable=False),
            sa.Column('is_excluded', sa.Boolean(), nullable=False),
            sa.Column('is_test', sa.Boolean(), nullable=False),
            sa.Column('content', sa.Text(), nullable=True),
            sa.Column('last_parsed_at', sa.DateTime(timezone=True), nullable=True),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
            sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(['project_id'], ['projects.id'], ondelete='CASCADE'),
            sa.PrimaryKeyConstraint('id'),
            sa.UniqueConstraint('project_id', 'file_path', name='uq_project_file_path'),
        )
    _ensure_index(bind, 'project_files', op.f('ix_project_files_project_id'), ['project_id'], unique=False)

    if 'project_index_jobs' not in existing_tables:
        op.create_table(
            'project_index_jobs',
            sa.Column('id', sa.String(length=36), nullable=False),
            sa.Column('project_id', sa.String(length=36), nullable=False),
            sa.Column('user_id', sa.String(length=36), nullable=False),
            sa.Column('status', sa.Enum('QUEUED', 'INDEXING', 'COMPLETED', 'FAILED', 'CANCELLED', name='project_index_status_enum', create_type=False), nullable=False),
            sa.Column('total_files', sa.Integer(), nullable=False),
            sa.Column('indexed_files', sa.Integer(), nullable=False),
            sa.Column('duration_ms', sa.Integer(), nullable=False),
            sa.Column('error_message', sa.Text(), nullable=True),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
            sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(['project_id'], ['projects.id'], ondelete='CASCADE'),
            sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
            sa.PrimaryKeyConstraint('id'),
        )
    _ensure_index(bind, 'project_index_jobs', op.f('ix_project_index_jobs_project_id'), ['project_id'], unique=False)
    _ensure_index(bind, 'project_index_jobs', op.f('ix_project_index_jobs_user_id'), ['user_id'], unique=False)

    if 'project_patches' not in existing_tables:
        op.create_table(
            'project_patches',
            sa.Column('id', sa.String(length=36), nullable=False),
            sa.Column('project_id', sa.String(length=36), nullable=False),
            sa.Column('user_id', sa.String(length=36), nullable=False),
            sa.Column('task_description', sa.String(length=500), nullable=False),
            sa.Column('status', sa.Enum('PROPOSED', 'APPROVED', 'APPLIED', 'REJECTED', 'ROLLED_BACK', name='patch_status_enum', create_type=False), nullable=False),
            sa.Column('patch_summary', sa.Text(), nullable=False),
            sa.Column('rollback_data_json', sa.Text(), nullable=True),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
            sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(['project_id'], ['projects.id'], ondelete='CASCADE'),
            sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
            sa.PrimaryKeyConstraint('id'),
        )
    _ensure_index(bind, 'project_patches', op.f('ix_project_patches_project_id'), ['project_id'], unique=False)
    _ensure_index(bind, 'project_patches', op.f('ix_project_patches_user_id'), ['user_id'], unique=False)

    if 'project_workflows' not in existing_tables:
        op.create_table(
            'project_workflows',
            sa.Column('id', sa.String(length=36), nullable=False),
            sa.Column('project_id', sa.String(length=36), nullable=False),
            sa.Column('user_id', sa.String(length=36), nullable=False),
            sa.Column('workflow_type', sa.String(length=50), nullable=False),
            sa.Column('current_stage', sa.String(length=50), nullable=False),
            sa.Column('stage_progress', sa.Float(), nullable=False),
            sa.Column('status', sa.Enum('ACTIVE', 'PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED', name='repair_workflow_status_enum', create_type=False), nullable=False),
            sa.Column('task_input', sa.Text(), nullable=True),
            sa.Column('log_events_json', sa.Text(), nullable=True),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
            sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(['project_id'], ['projects.id'], ondelete='CASCADE'),
            sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
            sa.PrimaryKeyConstraint('id'),
        )
    _ensure_index(bind, 'project_workflows', op.f('ix_project_workflows_project_id'), ['project_id'], unique=False)
    _ensure_index(bind, 'project_workflows', op.f('ix_project_workflows_user_id'), ['user_id'], unique=False)

    if 'project_patch_files' not in existing_tables:
        op.create_table(
            'project_patch_files',
            sa.Column('id', sa.String(length=36), nullable=False),
            sa.Column('patch_id', sa.String(length=36), nullable=False),
            sa.Column('file_path', sa.String(length=500), nullable=False),
            sa.Column('operation', sa.String(length=20), nullable=False),
            sa.Column('original_hash', sa.String(length=64), nullable=True),
            sa.Column('new_hash', sa.String(length=64), nullable=True),
            sa.Column('diff_content', sa.Text(), nullable=False),
            sa.Column('new_content', sa.Text(), nullable=True),
            sa.Column('status', sa.String(length=20), nullable=False),
            sa.Column('explanation', sa.String(length=500), nullable=False),
            sa.ForeignKeyConstraint(['patch_id'], ['project_patches.id'], ondelete='CASCADE'),
            sa.PrimaryKeyConstraint('id'),
        )
    _ensure_index(bind, 'project_patch_files', op.f('ix_project_patch_files_patch_id'), ['patch_id'], unique=False)

    if 'project_symbols' not in existing_tables:
        op.create_table(
            'project_symbols',
            sa.Column('id', sa.String(length=36), nullable=False),
            sa.Column('project_id', sa.String(length=36), nullable=False),
            sa.Column('file_id', sa.String(length=36), nullable=False),
            sa.Column('file_path', sa.String(length=500), nullable=False),
            sa.Column('symbol_name', sa.String(length=200), nullable=False),
            sa.Column('symbol_type', sa.String(length=50), nullable=False),
            sa.Column('container_name', sa.String(length=200), nullable=True),
            sa.Column('package_name', sa.String(length=300), nullable=True),
            sa.Column('return_type', sa.String(length=200), nullable=True),
            sa.Column('parameters_json', sa.Text(), nullable=True),
            sa.Column('annotations_json', sa.Text(), nullable=True),
            sa.Column('start_line', sa.Integer(), nullable=False),
            sa.Column('end_line', sa.Integer(), nullable=False),
            sa.Column('visibility', sa.String(length=20), nullable=False),
            sa.Column('documentation', sa.Text(), nullable=True),
            sa.ForeignKeyConstraint(['file_id'], ['project_files.id'], ondelete='CASCADE'),
            sa.ForeignKeyConstraint(['project_id'], ['projects.id'], ondelete='CASCADE'),
            sa.PrimaryKeyConstraint('id'),
        )
    _ensure_index(bind, 'project_symbols', op.f('ix_project_symbols_file_id'), ['file_id'], unique=False)
    _ensure_index(bind, 'project_symbols', op.f('ix_project_symbols_project_id'), ['project_id'], unique=False)
    _ensure_index(bind, 'project_symbols', op.f('ix_project_symbols_symbol_name'), ['symbol_name'], unique=False)

    # 2. Analytics Events OTel & Cascade Columns
    ae_cols = {c['name'] for c in insp.get_columns('analytics_events')}
    ae_to_add = [
        ('provider', sa.Column('provider', sa.String(length=50), nullable=True)),
        ('prompt_tokens', sa.Column('prompt_tokens', sa.Integer(), nullable=True)),
        ('completion_tokens', sa.Column('completion_tokens', sa.Integer(), nullable=True)),
        ('cost_usd', sa.Column('cost_usd', sa.Float(), nullable=True)),
        ('error_type', sa.Column('error_type', sa.String(length=50), nullable=True)),
        ('error_message', sa.Column('error_message', sa.String(length=500), nullable=True)),
        ('cascade_trail_json', sa.Column('cascade_trail_json', sa.Text(), nullable=True)),
    ]
    missing_ae = [col for name, col in ae_to_add if name not in ae_cols]
    if missing_ae:
        with op.batch_alter_table('analytics_events', schema=None) as batch_op:
            for col in missing_ae:
                batch_op.add_column(col)
    _ensure_index(bind, 'analytics_events', op.f('ix_analytics_events_error_type'), ['error_type'], unique=False)
    _ensure_index(bind, 'analytics_events', op.f('ix_analytics_events_provider'), ['provider'], unique=False)

    # 3. Payments & Promo Indexes / plan_id
    op.execute(sa.text("UPDATE payments SET discount_amount = 0 WHERE discount_amount IS NULL"))
    pay_cols = {c['name']: c for c in insp.get_columns('payments')}
    with op.batch_alter_table('payments', schema=None) as batch_op:
        if 'plan_id' not in pay_cols:
            batch_op.add_column(sa.Column('plan_id', sa.String(length=64), nullable=True))
        if 'coupon_code' in pay_cols and getattr(pay_cols['coupon_code']['type'], 'length', None) != 32:
            batch_op.alter_column('coupon_code', existing_type=sa.VARCHAR(length=64), type_=sa.String(length=32), existing_nullable=True)
        if 'discount_amount' in pay_cols and pay_cols['discount_amount'].get('nullable', True):
            batch_op.alter_column('discount_amount', existing_type=sa.INTEGER(), nullable=False, server_default='0')
    _ensure_index(bind, 'payments', 'ix_payments_created_at', ['created_at'], unique=False)
    _ensure_index(bind, 'payments', op.f('ix_payments_plan_id'), ['plan_id'], unique=False)
    _ensure_index(bind, 'payments', 'ix_payments_user_status', ['user_id', 'payment_status'], unique=False)
    _ensure_index(bind, 'promo_redemptions', 'ix_promo_redemptions_user', ['user_id'], unique=False)
    _ensure_index(bind, 'subscriptions', 'ix_subscriptions_period_end', ['current_period_end'], unique=False)
    _ensure_index(bind, 'subscriptions', 'ix_subscriptions_user_status', ['user_id', 'status'], unique=False)
    _ensure_index(bind, 'usage_records', 'ix_usage_records_user_date', ['user_id', 'date'], unique=False)

    # 4. Users auth_provider & Google OAuth fields
    u_cols = {c['name']: c for c in insp.get_columns('users')}
    with op.batch_alter_table('users', schema=None) as batch_op:
        if 'auth_provider' not in u_cols:
            batch_op.add_column(sa.Column('auth_provider', sa.Enum('LOCAL', 'GOOGLE', name='auth_provider_enum', create_type=False), server_default='LOCAL', nullable=False))
        if 'google_id' not in u_cols:
            batch_op.add_column(sa.Column('google_id', sa.String(length=100), nullable=True))
        if 'password_hash' in u_cols and not u_cols['password_hash'].get('nullable', False):
            batch_op.alter_column('password_hash', existing_type=sa.VARCHAR(length=255), nullable=True)
    _ensure_index(bind, 'users', op.f('ix_users_google_id'), ['google_id'], unique=True)

    # 5. Reconcile native enum columns cleanly across SQLite & PostgreSQL
    _alter_varchar_to_enum('feature_requests', 'status', 30, 'feature_request_status_enum', ('NEW', 'UNDER_REVIEW', 'PLANNED', 'IN_PROGRESS', 'COMPLETED', 'DECLINED', 'DUPLICATE', 'ON_HOLD'), is_pg, existing_server_default=sa.text("'NEW'"))
    _alter_varchar_to_enum('payments', 'payment_status', 30, 'payment_status_enum', ('CREATED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUNDED'), is_pg)
    _alter_varchar_to_enum('plans', 'billing_interval', 20, 'billing_interval_enum', ('LIFETIME', 'DAY', 'WEEK', 'MONTH'), is_pg)
    _alter_varchar_to_enum('security_logs', 'severity', 20, 'security_severity_enum', ('INFO', 'WARNING', 'CRITICAL'), is_pg)
    _alter_varchar_to_enum('subscriptions', 'status', 30, 'subscription_status_enum', ('ACTIVE', 'PAST_DUE', 'CANCELLED', 'HALTED', 'EXPIRED'), is_pg)
    _alter_varchar_to_enum('support_messages', 'sender_role', 30, 'user_role_enum', ('USER', 'AUDITOR', 'SUPPORT_AGENT', 'FINANCE_OPS', 'ADMIN'), is_pg)
    _alter_varchar_to_enum('support_tickets', 'category', 50, 'support_category_enum', ('ACCOUNT_ACCESS', 'BILLING_PAYMENT', 'AI_FUNCTIONALITY', 'EDITOR_INTEGRATION', 'PROJECT_INTELLIGENCE', 'BUG_REPORT', 'GENERAL_SUPPORT'), is_pg)
    _alter_varchar_to_enum('support_tickets', 'priority', 20, 'ticket_priority_enum', ('LOW', 'NORMAL', 'HIGH', 'URGENT'), is_pg, existing_server_default=sa.text("'NORMAL'"))
    _alter_varchar_to_enum('support_tickets', 'status', 30, 'ticket_status_enum', ('OPEN', 'IN_PROGRESS', 'WAITING_FOR_USER', 'WAITING_FOR_SUPPORT', 'RESOLVED', 'CLOSED'), is_pg, existing_server_default=sa.text("'OPEN'"))
    _alter_varchar_to_enum('user_devices', 'device_status', 20, 'device_status_enum', ('ACTIVE', 'REVOKED'), is_pg)
    _alter_varchar_to_enum('user_feedback', 'status', 30, 'feedback_status_enum', ('NEW', 'REVIEW_IN_PROGRESS', 'RESOLVED', 'ARCHIVED'), is_pg, existing_server_default=sa.text("'new'"))
    _alter_varchar_to_enum('user_sessions', 'session_status', 20, 'session_status_enum', ('ACTIVE', 'EXPIRED', 'REVOKED'), is_pg)
    _alter_varchar_to_enum('users', 'account_status', 30, 'account_status_enum', ('ACTIVE', 'SUSPENDED', 'DISABLED'), is_pg)
    _alter_varchar_to_enum('webhook_events', 'processing_status', 30, 'webhook_processing_status_enum', ('RECEIVED', 'PROCESSED', 'FAILED', 'IGNORED'), is_pg)


def downgrade() -> None:
    """Downgrade schema."""
    with op.batch_alter_table('users', schema=None) as batch_op:
        batch_op.drop_index(op.f('ix_users_google_id'))
        batch_op.alter_column('password_hash', existing_type=sa.VARCHAR(length=255), nullable=False)
        batch_op.drop_column('google_id')
        batch_op.drop_column('auth_provider')

    op.drop_index('ix_usage_records_user_date', table_name='usage_records')
    op.drop_index('ix_subscriptions_user_status', table_name='subscriptions')
    op.drop_index('ix_subscriptions_period_end', table_name='subscriptions')
    op.drop_index('ix_promo_redemptions_user', table_name='promo_redemptions')

    with op.batch_alter_table('payments', schema=None) as batch_op:
        batch_op.drop_index('ix_payments_user_status')
        batch_op.drop_index(op.f('ix_payments_plan_id'))
        batch_op.drop_index('ix_payments_created_at')
        batch_op.alter_column('discount_amount', existing_type=sa.INTEGER(), nullable=True)
        batch_op.alter_column('coupon_code', existing_type=sa.String(length=32), type_=sa.VARCHAR(length=64), existing_nullable=True)
        batch_op.drop_column('plan_id')

    with op.batch_alter_table('analytics_events', schema=None) as batch_op:
        batch_op.drop_index(op.f('ix_analytics_events_provider'))
        batch_op.drop_index(op.f('ix_analytics_events_error_type'))
        batch_op.drop_column('cascade_trail_json')
        batch_op.drop_column('error_message')
        batch_op.drop_column('error_type')
        batch_op.drop_column('cost_usd')
        batch_op.drop_column('completion_tokens')
        batch_op.drop_column('prompt_tokens')
        batch_op.drop_column('provider')

    op.drop_index(op.f('ix_project_symbols_symbol_name'), table_name='project_symbols')
    op.drop_index(op.f('ix_project_symbols_project_id'), table_name='project_symbols')
    op.drop_index(op.f('ix_project_symbols_file_id'), table_name='project_symbols')
    op.drop_table('project_symbols')
    op.drop_index(op.f('ix_project_patch_files_patch_id'), table_name='project_patch_files')
    op.drop_table('project_patch_files')
    op.drop_index(op.f('ix_project_workflows_user_id'), table_name='project_workflows')
    op.drop_index(op.f('ix_project_workflows_project_id'), table_name='project_workflows')
    op.drop_table('project_workflows')
    op.drop_index(op.f('ix_project_patches_user_id'), table_name='project_patches')
    op.drop_index(op.f('ix_project_patches_project_id'), table_name='project_patches')
    op.drop_table('project_patches')
    op.drop_index(op.f('ix_project_index_jobs_user_id'), table_name='project_index_jobs')
    op.drop_index(op.f('ix_project_index_jobs_project_id'), table_name='project_index_jobs')
    op.drop_table('project_index_jobs')
    op.drop_index(op.f('ix_project_files_project_id'), table_name='project_files')
    op.drop_table('project_files')
    op.drop_index(op.f('ix_project_dependencies_project_id'), table_name='project_dependencies')
    op.drop_table('project_dependencies')
    op.drop_index(op.f('ix_projects_user_id'), table_name='projects')
    op.drop_table('projects')
