"""
FastAC — Phase 8 Admin Dashboard & System Governance Endpoints
Provides RBAC-guarded administrative controls, user management, audit trails, and system observability.
"""

import json
from datetime import timedelta
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.provider_manager import ProviderManager
from app.db.base import utc_now
from app.db.session import get_db
from app.models.admin import AdminAuditLog
from app.models.device import UserDevice
from app.models.feature_flag import FeatureFlag, FeatureFlagChange
from app.models.feedback import UserFeedback
from app.models.session import UserSession
from app.models.subscription import Plan, Subscription, Payment, UsageRecord
from app.models.support import SupportTicket
from app.models.user import User
from app.models.enums import (
    SubscriptionStatus,
    SessionStatus,
    FeedbackStatus,
    TicketStatus,
    UserRole,
    AccountStatus,
    PlanTier,
    PaymentStatus,
    DeviceStatus,
)
from app.schemas.admin import (
    AdminAuditLogDTO,
    AdminSystemHealthResponse,
    AdminUserRoleUpdateRequest,
    AdminUserSummaryDTO,
    AdminUserSuspendRequest,
    AdminAIProviderInfo,
    AdminAIProviderStatusResponse,
    AdminUpdateAIProviderRequest,
    AdminTestAIProviderRequest,
    AdminAddUserNoteRequest,
    AdminPaymentSummaryDTO,
    AdminRefundRequest,
    AdminSubscriptionSummaryDTO,
    AdminRevenueAnalyticsResponse,
    AdminAIDetailedCostResponse,
    AdminAIFailureAnalyticsResponse,
    AdminBackgroundJobDTO,
    AdminSettingsDTO,
    AdminFeatureFlagDTO,
    AdminFeatureFlagUpdateRequest,
    AdminPlanUpdateRequest,
    AdminExtensionConfigDTO,
    AdminExtensionConfigUpdateRequest,
)
from app.schemas.payment import PlanResponse
from app.schemas.promo import (
    AdminGrantSubscriptionRequest,
    AdminPromoCodeCreateRequest,
    AdminPromoCodeUpdateRequest,
    AdminPromoCodeDTO,
    AdminPromoMetricsResponse,
)
from app.services.promo_service import PromoService
from app.services.analytics.analytics_queries import AnalyticsQueries
from app.services.rbac_service import (
    AdminPermission,
    AuditService,
    require_admin_permission,
)


router = APIRouter(prefix="/admin", tags=["Admin Governance"])


# --- Admin Analytics ---

@router.get("/analytics/overview")
async def get_admin_analytics_overview(
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_ANALYTICS)),
    db: AsyncSession = Depends(get_db),
):
    """Provides high-level SaaS adoption, user counts, and AI consumption metrics."""
    return await AnalyticsQueries.get_overview(db)


@router.get("/analytics/features")
async def get_admin_feature_adoption(
    days: int = Query(default=30, ge=1, le=365),
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_ANALYTICS)),
    db: AsyncSession = Depends(get_db),
):
    """Returns adoption rates and average latencies across all registered features."""
    return await AnalyticsQueries.get_feature_adoption(db, days=days)


@router.get("/analytics/ai")
async def get_admin_ai_performance(
    days: int = Query(default=7, ge=1, le=90),
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_ANALYTICS)),
    db: AsyncSession = Depends(get_db),
):
    """Returns AI latency percentiles (P50, P95), error breakdowns, and token distributions."""
    return await AnalyticsQueries.get_ai_performance(db, days=days)


@router.get("/analytics/ai-failures", response_model=AdminAIFailureAnalyticsResponse)
async def get_admin_ai_failures(
    days: int = Query(default=7, ge=1, le=90),
    limit: int = Query(default=50, ge=1, le=200),
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_ANALYTICS)),
    db: AsyncSession = Depends(get_db),
):
    """
    Returns granular AI error rates, primary model failure breakdowns,
    fallback recovery statistics, and recent failure incidents.
    """
    return await AnalyticsQueries.get_ai_errors_and_failures(db, days=days, limit=limit)


@router.get("/analytics/projects")
async def get_admin_project_metrics(
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_ANALYTICS)),
    db: AsyncSession = Depends(get_db),
):
    """Measures multi-file project indexing, patch generations, and rollback frequencies."""
    return await AnalyticsQueries.get_project_intelligence_metrics(db)


# --- User Management ---

@router.get("/users", response_model=List[AdminUserSummaryDTO])
async def list_admin_users(
    search: Optional[str] = Query(default=None, max_length=100),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_USERS)),
    db: AsyncSession = Depends(get_db),
):
    """Lists registered users with roles, subscription tiers, and session counts."""
    query = select(User).order_by(User.created_at.desc())
    if search:
        from app.core.security import escape_like
        safe_s = escape_like(search)
        query = query.where(User.email.ilike(f"%{safe_s}%", escape="\\") | User.display_name.ilike(f"%{safe_s}%", escape="\\"))

    query = query.limit(limit).offset(offset)
    res = await db.execute(query)
    users = res.scalars().all()

    summaries = []
    for u in users:
        # Fetch active sub
        sub_q = select(Subscription, Plan).join(Plan, Subscription.plan_id == Plan.id).where(
            Subscription.user_id == u.id,
            Subscription.status == SubscriptionStatus.ACTIVE.value
        )
        sub_res = await db.execute(sub_q)
        sub_row = sub_res.first()

        plan_id = sub_row[0].plan_id if sub_row else PlanTier.FREE.value
        plan_name = sub_row[1].name if sub_row else "Free Tier"

        # Count devices
        dev_count = (await db.execute(select(func.count(UserDevice.id)).where(UserDevice.user_id == u.id))).scalar_one() or 0
        # Count sessions
        sess_count = (await db.execute(
            select(func.count(UserSession.id)).where(
                UserSession.user_id == u.id,
                UserSession.session_status == SessionStatus.ACTIVE.value
            )
        )).scalar_one() or 0

        summaries.append(
            AdminUserSummaryDTO(
                id=u.id,
                email=u.email,
                display_name=u.display_name,
                role=u.role or UserRole.USER.value,
                account_status=u.account_status,
                email_verified=u.email_verified,
                created_at=u.created_at,
                last_login_at=u.last_login_at,
                plan_id=plan_id,
                plan_name=plan_name,
                device_count=dev_count,
                active_session_count=sess_count,
            )
        )
    return summaries


@router.post("/users/{user_id}/suspend")
async def suspend_user(
    user_id: str,
    payload: AdminUserSuspendRequest,
    request: Request,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_USERS)),
    db: AsyncSession = Depends(get_db),
):
    """Suspends a user account and terminates all active sessions. Audited."""
    target_q = select(User).where(User.id == user_id)
    target = (await db.execute(target_q)).scalars().first()
    if not target:
        raise HTTPException(status_code=404, detail="Target user not found.")

    if target.role == UserRole.ADMIN.value and target.id == admin.id:
        raise HTTPException(status_code=400, detail="Administrators cannot suspend their own account.")

    target.account_status = AccountStatus.SUSPENDED.value

    # Terminate all active sessions
    await db.execute(
        update(UserSession)
        .where(UserSession.user_id == user_id)
        .values(session_status=SessionStatus.REVOKED.value)
    )
    await db.commit()
    from app.services.auth_cache import AuthCache
    await AuthCache.invalidate_user(user_id)

    await AuditService.log_admin_action(
        db=db,
        admin_user=admin,
        action="USER_SUSPENDED",
        resource_type="user",
        resource_id=user_id,
        target_user_id=user_id,
        details={"reason": payload.reason, "email": target.email},
        request=request,
    )

    return {"status": "success", "message": f"User '{target.email}' suspended.", "account_status": AccountStatus.SUSPENDED.value}


@router.post("/users/{user_id}/reactivate")
async def reactivate_user(
    user_id: str,
    request: Request,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_USERS)),
    db: AsyncSession = Depends(get_db),
):
    """Reactivates a suspended user account. Audited."""
    target_q = select(User).where(User.id == user_id)
    target = (await db.execute(target_q)).scalars().first()
    if not target:
        raise HTTPException(status_code=404, detail="Target user not found.")

    target.account_status = AccountStatus.ACTIVE.value
    await db.commit()
    from app.services.auth_cache import AuthCache
    await AuthCache.invalidate_user(user_id)

    await AuditService.log_admin_action(
        db=db,
        admin_user=admin,
        action="USER_REACTIVATED",
        resource_type="user",
        resource_id=user_id,
        target_user_id=user_id,
        details={"email": target.email},
        request=request,
    )

    return {"status": "success", "message": f"User '{target.email}' reactivated.", "account_status": AccountStatus.ACTIVE.value}


@router.post("/users/{user_id}/role")
async def update_user_role(
    user_id: str,
    payload: AdminUserRoleUpdateRequest,
    request: Request,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_ADMIN_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    """Assigns an administrative role. Restricted to Super Admins. Audited."""
    target_q = select(User).where(User.id == user_id)
    target = (await db.execute(target_q)).scalars().first()
    if not target:
        raise HTTPException(status_code=404, detail="Target user not found.")

    prev_role = target.role
    target.role = payload.role.upper()
    await db.commit()
    from app.services.auth_cache import AuthCache
    await AuthCache.invalidate_user(user_id)

    await AuditService.log_admin_action(
        db=db,
        admin_user=admin,
        action="USER_ROLE_UPDATED",
        resource_type="user",
        resource_id=user_id,
        target_user_id=user_id,
        details={"previous_role": prev_role, "new_role": target.role, "reason": payload.reason},
        request=request,
    )

    return {"status": "success", "user_id": user_id, "previous_role": prev_role, "new_role": target.role}


@router.post("/users/{user_id}/revoke-sessions")
async def revoke_user_sessions(
    user_id: str,
    request: Request,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_USERS)),
    db: AsyncSession = Depends(get_db),
):
    """Forcefully terminates all active sessions for a user. Audited."""
    res = await db.execute(
        update(UserSession)
        .where(UserSession.user_id == user_id, UserSession.session_status == SessionStatus.ACTIVE.value)
        .values(session_status=SessionStatus.REVOKED.value)
    )
    revoked_count = res.rowcount or 0
    await db.commit()
    from app.services.auth_cache import AuthCache
    await AuthCache.invalidate_user(user_id)

    await AuditService.log_admin_action(
        db=db,
        admin_user=admin,
        action="USER_SESSIONS_REVOKED",
        resource_type="user",
        resource_id=user_id,
        target_user_id=user_id,
        details={"revoked_count": revoked_count},
        request=request,
    )

    return {"status": "success", "revoked_sessions_count": revoked_count}


# --- Audit Logs ---

@router.get("/audit-logs", response_model=List[AdminAuditLogDTO])
async def list_admin_audit_logs(
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_AUDIT_LOGS)),
    db: AsyncSession = Depends(get_db),
):
    """Retrieves immutable administrative audit history."""
    q = select(AdminAuditLog).order_by(AdminAuditLog.created_at.desc()).limit(limit).offset(offset)
    res = await db.execute(q)
    return res.scalars().all()


# --- Operational Observability ---

@router.get("/system/health", response_model=AdminSystemHealthResponse)
async def get_admin_system_health(
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_ANALYTICS)),
    db: AsyncSession = Depends(get_db),
):
    """Provides internal system status across database, AI providers, and support queues."""
    # Database Probe
    db_ok = True
    db_latency_ms = 0
    try:
        t0 = utc_now()
        await db.execute(select(1))
        t1 = utc_now()
        db_latency_ms = round((t1 - t0).total_seconds() * 1000, 2)
    except Exception:
        db_ok = False

    # AI Provider Probe
    provider = ProviderManager.get_provider()
    provider_status = await provider.check_connection()

    # Redis Working Memory Probe
    from app.services.upstash_service import UpstashRedisService
    redis_status = await UpstashRedisService.check_connection()

    # Active queues
    active_sessions = (await db.execute(
        select(func.count(UserSession.id)).where(UserSession.session_status == SessionStatus.ACTIVE.value)
    )).scalar_one() or 0
    unresolved_tickets = (await db.execute(
        select(func.count(SupportTicket.id)).where(SupportTicket.status == TicketStatus.OPEN.value)
    )).scalar_one() or 0
    pending_feedback = (await db.execute(
        select(func.count(UserFeedback.id)).where(UserFeedback.status == FeedbackStatus.NEW.value)
    )).scalar_one() or 0

    return AdminSystemHealthResponse(
        status="healthy" if db_ok and provider_status.get("available") else "degraded",
        timestamp=utc_now(),
        database={"connected": db_ok, "ping_ms": db_latency_ms},
        ai_providers=provider_status,
        redis=redis_status,
        active_sessions_count=active_sessions,
        unresolved_tickets_count=unresolved_tickets,
        pending_feedback_count=pending_feedback,
    )


@router.post("/subscriptions/grant")
async def grant_user_subscription(
    payload: AdminGrantSubscriptionRequest,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_USERS)),
    db: AsyncSession = Depends(get_db),
):
    """
    Grants free promotional access directly to a specific user account.
    Designed for campus ambassador giveaways, hackathon winner passes, and influencer trials.
    """
    return await PromoService.grant_admin_subscription(
        db=db,
        admin_user=admin,
        target_email=payload.target_email,
        plan_id=payload.plan_id,
        duration_days=payload.duration_days,
        reason=payload.reason,
    )


# --- Coupon & Promotional Code Governance ---

@router.get("/coupons", response_model=List[AdminPromoCodeDTO])
async def list_admin_coupons(
    search: Optional[str] = Query(default=None, max_length=50),
    active_only: Optional[bool] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_SUBSCRIPTIONS)),
    db: AsyncSession = Depends(get_db),
):
    """Lists all promotional coupon codes with usage counts, discount rates, and status."""
    return await PromoService.list_coupons(
        db=db,
        search=search,
        active_only=active_only,
        limit=limit,
        offset=offset,
    )


@router.get("/coupons/metrics", response_model=AdminPromoMetricsResponse)
async def get_admin_coupon_metrics(
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_SUBSCRIPTIONS)),
    db: AsyncSession = Depends(get_db),
):
    """Returns aggregate coupon metrics including total count, active count, and recent redemption log."""
    return await PromoService.get_coupon_metrics(db=db)


@router.post("/coupons", response_model=AdminPromoCodeDTO, status_code=status.HTTP_201_CREATED)
async def create_admin_coupon(
    payload: AdminPromoCodeCreateRequest,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_SUBSCRIPTIONS)),
    db: AsyncSession = Depends(get_db),
):
    """Creates a new promotional discount or 100% free pass coupon."""
    return await PromoService.create_coupon(
        db=db,
        admin_user=admin,
        data=payload,
    )


@router.put("/coupons/{coupon_id}", response_model=AdminPromoCodeDTO)
async def update_admin_coupon(
    coupon_id: str,
    payload: AdminPromoCodeUpdateRequest,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_SUBSCRIPTIONS)),
    db: AsyncSession = Depends(get_db),
):
    """Updates an existing coupon's terms, discounts, caps, or expiration date."""
    return await PromoService.update_coupon(
        db=db,
        admin_user=admin,
        coupon_id=coupon_id,
        data=payload,
    )


@router.post("/coupons/{coupon_id}/toggle", response_model=AdminPromoCodeDTO)
async def toggle_admin_coupon_status(
    coupon_id: str,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_SUBSCRIPTIONS)),
    db: AsyncSession = Depends(get_db),
):
    """Toggles a coupon between active and paused states instantly."""
    return await PromoService.toggle_coupon_active(
        db=db,
        admin_user=admin,
        coupon_id=coupon_id,
    )


@router.delete("/coupons/{coupon_id}")
async def delete_admin_coupon(
    coupon_id: str,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_SUBSCRIPTIONS)),
    db: AsyncSession = Depends(get_db),
):
    """Permanently deletes a promotional coupon."""
    success = await PromoService.delete_coupon(
        db=db,
        admin_user=admin,
        coupon_id=coupon_id,
    )
    return {"success": success, "message": "Coupon deleted successfully."}


# ------------------------------------------------------------------------------
# DYNAMIC AI PROVIDER GOVERNANCE & SWITCHING
# ------------------------------------------------------------------------------

@router.get("/ai-provider", response_model=AdminAIProviderStatusResponse)
async def get_admin_ai_provider_status(
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_ANALYTICS)),
    db: AsyncSession = Depends(get_db),
):
    """
    Returns the currently active default AI provider and model,
    along with the complete catalog of supported providers and their configuration status.
    """
    active_provider = ProviderManager.get_default_provider_name()
    active_model = ProviderManager.get_default_model_name()
    if not active_model:
        prov = ProviderManager.get_provider()
        active_model = getattr(prov, "model_name", "default")

    catalog_raw = ProviderManager.get_providers_catalog()
    catalog = [AdminAIProviderInfo(**c) for c in catalog_raw]

    return AdminAIProviderStatusResponse(
        active_provider=active_provider,
        active_model=active_model,
        available_providers=catalog,
    )


@router.put("/ai-provider", response_model=AdminAIProviderStatusResponse)
async def update_admin_ai_provider(
    payload: AdminUpdateAIProviderRequest,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_FEATURE_FLAGS)),
    db: AsyncSession = Depends(get_db),
):
    """
    Switches the platform default AI provider and model dynamically.
    Probes provider connectivity before committing the switch.
    Persists configuration in the database and audit trail.
    """
    target_provider = payload.provider.lower().strip()
    target_model = payload.model.strip() if payload.model else None

    # 1. Probe connectivity to target provider
    try:
        test_prov = ProviderManager.get_provider(override=target_provider, model_override=target_model)
        health = await test_prov.check_connection()
        if not health.get("available"):
            err_msg = health.get("error", "Provider connection check failed")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot switch to '{target_provider}': {err_msg}",
            )
        resolved_model = target_model or getattr(test_prov, "model_name", "default")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Provider verification failed for '{target_provider}': {str(exc)}",
        )

    # 2. Update ProviderManager in-memory and propagate via Redis across workers
    from app.services.platform_settings import publish_active_ai_provider
    ProviderManager.set_default_provider_name(target_provider, resolved_model)
    await publish_active_ai_provider(target_provider, resolved_model)

    # 3. Persist setting in FeatureFlag table for restart persistence
    flag_q = select(FeatureFlag).where(FeatureFlag.key == "active_ai_provider")
    flag_res = await db.execute(flag_q)
    flag = flag_res.scalar_one_or_none()
    new_state = json.dumps({"provider": target_provider, "model": resolved_model})

    if not flag:
        flag = FeatureFlag(
            key="active_ai_provider",
            name="Active Default AI Provider",
            description=new_state,
            is_enabled=True,
            target_audience="all",
            created_by_id=admin.id,
        )
        db.add(flag)
    else:
        prev_state = flag.description
        flag.description = new_state
        flag.updated_at = utc_now()
        change = FeatureFlagChange(
            flag_id=flag.id,
            admin_user_id=admin.id,
            previous_state_json=prev_state or "{}",
            new_state_json=new_state,
            reason=f"Admin switched default AI provider to {target_provider} ({resolved_model})",
        )
        db.add(change)

    # 4. Audit Log
    audit = AdminAuditLog(
        admin_user_id=admin.id,
        action="SWITCH_DEFAULT_AI_PROVIDER",
        resource_type="AI_SYSTEM",
        resource_id=target_provider,
        details_json=new_state,
    )
    db.add(audit)
    await db.commit()

    catalog_raw = ProviderManager.get_providers_catalog()
    catalog = [AdminAIProviderInfo(**c) for c in catalog_raw]

    return AdminAIProviderStatusResponse(
        active_provider=target_provider,
        active_model=resolved_model,
        available_providers=catalog,
    )


@router.post("/ai-provider/test")
async def test_admin_ai_provider(
    payload: AdminTestAIProviderRequest,
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_ANALYTICS)),
):
    """
    On-demand connectivity and latency probe for any registered AI provider.
    Does not change active provider settings.
    """
    target_provider = payload.provider.lower().strip()
    target_model = payload.model.strip() if payload.model else None

    try:
        prov = ProviderManager.get_provider(override=target_provider, model_override=target_model)
        health = await prov.check_connection()
        return {
            "provider": target_provider,
            "model": getattr(prov, "model_name", target_model),
            "available": health.get("available", False),
            "latency_ms": health.get("latency_ms"),
            "sample_response": health.get("sample_response"),
            "available_models": health.get("available_models"),
            "error": health.get("error"),
        }
    except Exception as exc:
        return {
            "provider": target_provider,
            "model": target_model,
            "available": False,
            "error": str(exc),
        }


# ------------------------------------------------------------------------------
# INDIVIDUAL CUSTOMER MANAGEMENT & DETAIL VIEW
# ------------------------------------------------------------------------------

@router.get("/users/{user_id}")
async def get_admin_user_details(
    user_id: str,
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_USERS)),
    db: AsyncSession = Depends(get_db),
):
    """Retrieves full customer account details, subscription history, payments, devices, and sessions."""
    user_q = select(User).where(User.id == user_id)
    target = (await db.execute(user_q)).scalars().first()
    if not target:
        raise HTTPException(status_code=404, detail="Customer not found.")

    # Fetch active subscription
    sub_q = select(Subscription, Plan).join(Plan, Subscription.plan_id == Plan.id).where(
        Subscription.user_id == user_id,
        Subscription.status == SubscriptionStatus.ACTIVE.value
    )
    sub_row = (await db.execute(sub_q)).first()
    active_sub = {
        "id": sub_row[0].id if sub_row else None,
        "plan_id": sub_row[0].plan_id if sub_row else "FREE",
        "plan_name": sub_row[1].name if sub_row else "Free Tier",
        "status": sub_row[0].status if sub_row else "ACTIVE",
        "current_period_end": sub_row[0].current_period_end.isoformat() if sub_row else None,
        "cancel_at_period_end": sub_row[0].cancel_at_period_end if sub_row else False,
    }

    # Fetch all subscriptions
    all_subs_q = select(Subscription, Plan).join(Plan, Subscription.plan_id == Plan.id).where(
        Subscription.user_id == user_id
    ).order_by(Subscription.created_at.desc())
    subs_rows = (await db.execute(all_subs_q)).all()
    subscriptions = [
        {
            "id": s[0].id,
            "plan_id": s[0].plan_id,
            "plan_name": s[1].name,
            "status": s[0].status,
            "current_period_start": s[0].current_period_start.isoformat(),
            "current_period_end": s[0].current_period_end.isoformat(),
            "created_at": s[0].created_at.isoformat(),
        }
        for s in subs_rows
    ]

    # Fetch all payments
    payments_q = select(Payment).where(Payment.user_id == user_id).order_by(Payment.created_at.desc())
    payments_rows = (await db.execute(payments_q)).scalars().all()
    payments = [
        {
            "id": p.id,
            "amount_rupees": p.amount / 100.0,
            "currency": p.currency,
            "status": p.payment_status,
            "provider_order_id": p.provider_order_id,
            "provider_payment_id": p.provider_payment_id,
            "coupon_code": p.coupon_code,
            "created_at": p.created_at.isoformat(),
        }
        for p in payments_rows
    ]

    # Fetch devices
    dev_q = select(UserDevice).where(UserDevice.user_id == user_id).order_by(UserDevice.created_at.desc())
    devices = [
        {
            "id": d.id,
            "device_id": d.device_id,
            "device_name": d.device_name,
            "browser_name": d.browser_name,
            "browser_version": d.browser_version,
            "device_status": d.device_status,
            "last_seen_at": d.last_seen_at.isoformat() if d.last_seen_at else None,
            "created_at": d.created_at.isoformat(),
        }
        for d in (await db.execute(dev_q)).scalars().all()
    ]

    # Fetch active sessions
    sess_q = select(UserSession).where(UserSession.user_id == user_id).order_by(UserSession.created_at.desc())
    sessions = [
        {
            "id": s.id,
            "device_id": s.device_id,
            "session_status": s.session_status,
            "created_at": s.created_at.isoformat(),
            "expires_at": s.expires_at.isoformat(),
        }
        for s in (await db.execute(sess_q)).scalars().all()
    ]

    # Fetch private admin notes from audit log
    notes_q = select(AdminAuditLog).where(
        AdminAuditLog.target_user_id == user_id,
        AdminAuditLog.action == "USER_ADMIN_NOTE"
    ).order_by(AdminAuditLog.created_at.desc())
    notes = [
        {
            "id": n.id,
            "note": json.loads(n.details_json or "{}").get("note", ""),
            "admin_email": json.loads(n.details_json or "{}").get("admin_email", "Admin"),
            "created_at": n.created_at.isoformat(),
        }
        for n in (await db.execute(notes_q)).scalars().all()
    ]

    # Fetch total AI requests
    usage_q = select(func.coalesce(func.sum(UsageRecord.request_count), 0)).where(UsageRecord.user_id == user_id)
    ai_requests_count = (await db.execute(usage_q)).scalar_one() or 0

    return {
        "user": {
            "id": target.id,
            "email": target.email,
            "display_name": target.display_name,
            "role": target.role or UserRole.USER.value,
            "account_status": target.account_status,
            "email_verified": target.email_verified,
            "created_at": target.created_at.isoformat(),
            "last_login_at": target.last_login_at.isoformat() if target.last_login_at else None,
        },
        "active_subscription": active_sub,
        "subscriptions": subscriptions,
        "payments": payments,
        "devices": devices,
        "sessions": sessions,
        "notes": notes,
        "ai_requests_count": ai_requests_count,
    }


@router.post("/users/{user_id}/ban")
async def ban_user(
    user_id: str,
    payload: AdminUserSuspendRequest,
    request: Request,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_USERS)),
    db: AsyncSession = Depends(get_db),
):
    """Permanently bans a user account and terminates all sessions. Audited."""
    target_q = select(User).where(User.id == user_id)
    target = (await db.execute(target_q)).scalars().first()
    if not target:
        raise HTTPException(status_code=404, detail="Customer not found.")

    target.account_status = AccountStatus.DISABLED.value
    await db.execute(
        update(UserSession)
        .where(UserSession.user_id == user_id)
        .values(session_status=SessionStatus.REVOKED.value)
    )
    await db.commit()
    from app.services.auth_cache import AuthCache
    await AuthCache.invalidate_user(user_id)

    await AuditService.log_admin_action(
        db=db,
        admin_user=admin,
        action="USER_BANNED",
        resource_type="user",
        resource_id=user_id,
        target_user_id=user_id,
        details={"reason": payload.reason, "email": target.email},
        request=request,
    )
    return {"status": "success", "message": f"User '{target.email}' banned.", "account_status": AccountStatus.DISABLED.value}


@router.post("/users/{user_id}/unban")
async def unban_user(
    user_id: str,
    request: Request,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_USERS)),
    db: AsyncSession = Depends(get_db),
):
    """Unbans a user account. Audited."""
    target_q = select(User).where(User.id == user_id)
    target = (await db.execute(target_q)).scalars().first()
    if not target:
        raise HTTPException(status_code=404, detail="Customer not found.")

    target.account_status = AccountStatus.ACTIVE.value
    await db.commit()
    from app.services.auth_cache import AuthCache
    await AuthCache.invalidate_user(user_id)

    await AuditService.log_admin_action(
        db=db,
        admin_user=admin,
        action="USER_UNBANNED",
        resource_type="user",
        resource_id=user_id,
        target_user_id=user_id,
        details={"email": target.email},
        request=request,
    )
    return {"status": "success", "message": f"User '{target.email}' restored to active state."}


@router.post("/users/{user_id}/notes")
async def add_admin_user_note(
    user_id: str,
    payload: AdminAddUserNoteRequest,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_USERS)),
    db: AsyncSession = Depends(get_db),
):
    """Appends a private administrative note to a user's record. Audited."""
    target_q = select(User).where(User.id == user_id)
    target = (await db.execute(target_q)).scalars().first()
    if not target:
        raise HTTPException(status_code=404, detail="Customer not found.")

    note_record = AdminAuditLog(
        admin_user_id=admin.id,
        target_user_id=user_id,
        action="USER_ADMIN_NOTE",
        resource_type="user",
        resource_id=user_id,
        details_json=json.dumps({"note": payload.note, "admin_email": admin.email}),
    )
    db.add(note_record)
    await db.commit()
    await db.refresh(note_record)
    return {
        "status": "success",
        "id": note_record.id,
        "note": payload.note,
        "created_at": note_record.created_at.isoformat(),
        "admin_email": admin.email,
    }


@router.post("/users/{user_id}/devices/{device_id}/revoke")
async def revoke_user_device(
    user_id: str,
    device_id: str,
    request: Request,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_USERS)),
    db: AsyncSession = Depends(get_db),
):
    """Revokes a registered device installation for a user. Audited."""
    dev_q = select(UserDevice).where(UserDevice.user_id == user_id, UserDevice.device_id == device_id)
    dev = (await db.execute(dev_q)).scalars().first()
    if not dev:
        raise HTTPException(status_code=404, detail="Device not found for this user.")

    dev.device_status = DeviceStatus.REVOKED.value
    # Also revoke active sessions on this device
    await db.execute(
        update(UserSession)
        .where(UserSession.user_id == user_id, UserSession.device_id == device_id)
        .values(session_status=SessionStatus.REVOKED.value)
    )
    await db.commit()
    from app.services.auth_cache import AuthCache
    await AuthCache.invalidate_device(user_id, device_id)
    await AuthCache.invalidate_user(user_id)

    await AuditService.log_admin_action(
        db=db,
        admin_user=admin,
        action="USER_DEVICE_REVOKED",
        resource_type="device",
        resource_id=device_id,
        target_user_id=user_id,
        details={"device_id": device_id, "device_name": dev.device_name},
        request=request,
    )
    return {"status": "success", "message": f"Device '{device_id}' revoked."}


# ------------------------------------------------------------------------------
# SUBSCRIPTIONS & PLANS MANAGEMENT
# ------------------------------------------------------------------------------

@router.get("/subscriptions", response_model=List[AdminSubscriptionSummaryDTO])
async def list_admin_subscriptions(
    search: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_SUBSCRIPTIONS)),
    db: AsyncSession = Depends(get_db),
):
    """Lists all customer subscriptions with user emails and plan names."""
    q = select(Subscription, User, Plan).join(User, Subscription.user_id == User.id).join(Plan, Subscription.plan_id == Plan.id)
    if search:
        q = q.where(User.email.ilike(f"%{search}%"))
    if status_filter:
        q = q.where(Subscription.status == status_filter.upper())

    q = q.order_by(Subscription.created_at.desc()).limit(limit).offset(offset)
    res = await db.execute(q)
    rows = res.all()

    output = []
    for sub, u, p in rows:
        output.append(
            AdminSubscriptionSummaryDTO(
                id=sub.id,
                user_id=u.id,
                user_email=u.email,
                plan_id=sub.plan_id,
                plan_name=p.name,
                status=sub.status,
                billing_provider=sub.billing_provider,
                current_period_start=sub.current_period_start,
                current_period_end=sub.current_period_end,
                cancel_at_period_end=sub.cancel_at_period_end,
                created_at=sub.created_at,
            )
        )
    return output


@router.post("/subscriptions/{subscription_id}/cancel")
async def admin_cancel_subscription(
    subscription_id: str,
    request: Request,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_SUBSCRIPTIONS)),
    db: AsyncSession = Depends(get_db),
):
    """Administratively cancels an active subscription immediately. Audited."""
    sub_q = select(Subscription).where(Subscription.id == subscription_id)
    sub = (await db.execute(sub_q)).scalars().first()
    if not sub:
        raise HTTPException(status_code=404, detail="Subscription not found.")

    sub.status = SubscriptionStatus.CANCELLED.value
    sub.cancel_at_period_end = True
    await db.commit()
    from app.services.auth_cache import AuthCache
    await AuthCache.invalidate_subscription(sub.user_id)

    await AuditService.log_admin_action(
        db=db,
        admin_user=admin,
        action="SUBSCRIPTION_CANCELLED_BY_ADMIN",
        resource_type="subscription",
        resource_id=subscription_id,
        target_user_id=sub.user_id,
        details={"plan_id": sub.plan_id},
        request=request,
    )
    return {"status": "success", "message": f"Subscription '{subscription_id}' cancelled."}


# ------------------------------------------------------------------------------
# PAYMENTS & REFUND RECONCILIATION
# ------------------------------------------------------------------------------

@router.get("/payments", response_model=List[AdminPaymentSummaryDTO])
async def list_admin_payments(
    search: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_ANALYTICS)),
    db: AsyncSession = Depends(get_db),
):
    """Lists payments across all customers with order IDs and payment status."""
    q = select(Payment, User).join(User, Payment.user_id == User.id)
    if search:
        from app.core.security import escape_like
        safe_s = escape_like(search)
        q = q.where(
            User.email.ilike(f"%{safe_s}%", escape="\\") |
            Payment.provider_order_id.ilike(f"%{safe_s}%", escape="\\") |
            Payment.provider_payment_id.ilike(f"%{safe_s}%", escape="\\")
        )
    if status_filter:
        q = q.where(Payment.payment_status == status_filter.upper())

    q = q.order_by(Payment.created_at.desc()).limit(limit).offset(offset)
    res = await db.execute(q)
    rows = res.all()

    output = []
    plan_titles = {
        "FREE": "Free Tier",
        "PLAN_CORE_PASS": "Core Pass",
        "PLAN_AUTOPILOT_PASS": "AutoPilot Pass",
    }
    for pay, u in rows:
        resolved_plan_id = pay.plan_id or pay.subscription_id
        output.append(
            AdminPaymentSummaryDTO(
                id=pay.id,
                user_id=u.id,
                user_email=u.email,
                plan_id=resolved_plan_id,
                plan_name=plan_titles.get((pay.plan_id or "").upper(), pay.plan_id or "FastAC Pass"),
                amount_paise=pay.amount,
                amount_rupees=round(pay.amount / 100.0, 2),
                currency=pay.currency,
                payment_status=pay.payment_status,
                provider=pay.provider,
                provider_order_id=pay.provider_order_id,
                provider_payment_id=pay.provider_payment_id,
                coupon_code=pay.coupon_code,
                discount_amount_paise=pay.discount_amount,
                created_at=pay.created_at,
                verified_at=pay.verified_at,
            )
        )
    return output


@router.post("/payments/{payment_id}/refund")
async def refund_payment(
    payment_id: str,
    payload: AdminRefundRequest,
    request: Request,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_SUBSCRIPTIONS)),
    db: AsyncSession = Depends(get_db),
):
    """
    Executes a verified refund on an individual payment (calling Razorpay SDK when live).
    Enforces mandatory administrative reason and updates subscription entitlements. Audited.
    """
    import asyncio
    from app.core.config import settings

    pay_q = select(Payment).where(Payment.id == payment_id)
    pay = (await db.execute(pay_q)).scalars().first()
    if not pay:
        raise HTTPException(status_code=404, detail="Payment record not found.")

    if pay.payment_status == PaymentStatus.REFUNDED.value:
        raise HTTPException(status_code=400, detail="This payment has already been refunded.")

    refund_amount = payload.amount_paise if payload.amount_paise and payload.amount_paise > 0 else pay.amount
    if refund_amount > pay.amount:
        raise HTTPException(status_code=400, detail="Refund amount cannot exceed original payment amount.")

    provider_refund_id = None
    is_live_razorpay = (
        settings.ENVIRONMENT != "test"
        and settings.is_razorpay_configured
        and pay.provider_payment_id
        and not pay.provider_payment_id.startswith("pay_sandbox_")
    )
    if is_live_razorpay:
        try:
            import razorpay
            client = razorpay.Client(auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET))
            refund_resp = await asyncio.wait_for(
                asyncio.to_thread(
                    client.payment.refund,
                    pay.provider_payment_id,
                    {
                        "amount": refund_amount,
                        "speed": "normal",
                        "notes": {"reason": payload.reason, "admin_id": admin.id},
                    },
                ),
                timeout=15.0,
            )
            provider_refund_id = refund_resp.get("id")
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Razorpay gateway refund failed: {exc}",
            )

    # Mark payment as refunded
    pay.payment_status = PaymentStatus.REFUNDED.value

    # If user has an active subscription tied to this payment, cancel it
    if pay.subscription_id:
        sub_q = select(Subscription).where(Subscription.id == pay.subscription_id)
        sub = (await db.execute(sub_q)).scalars().first()
        if sub:
            sub.status = SubscriptionStatus.CANCELLED.value

    await db.commit()
    from app.services.auth_cache import AuthCache
    await AuthCache.invalidate_subscription(pay.user_id)

    # Log audit event
    await AuditService.log_admin_action(
        db=db,
        admin_user=admin,
        action="PAYMENT_REFUNDED",
        resource_type="payment",
        resource_id=payment_id,
        target_user_id=pay.user_id,
        details={
            "amount_rupees": round(refund_amount / 100.0, 2),
            "reason": payload.reason,
            "provider_payment_id": pay.provider_payment_id,
            "provider_refund_id": provider_refund_id,
        },
        request=request,
    )

    return {
        "status": "success",
        "payment_id": payment_id,
        "provider_refund_id": provider_refund_id,
        "payment_status": PaymentStatus.REFUNDED.value,
        "amount_refunded_rupees": round(refund_amount / 100.0, 2),
        "reason": payload.reason,
    }


@router.get("/refunds", response_model=List[AdminPaymentSummaryDTO])
async def list_admin_refunds(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_ANALYTICS)),
    db: AsyncSession = Depends(get_db),
):
    """Lists all refunded payments and historical refunds."""
    return await list_admin_payments(
        search=None,
        status_filter="REFUNDED",
        limit=limit,
        offset=offset,
        admin=admin,
        db=db,
    )


# ------------------------------------------------------------------------------
# REVENUE & FINANCIAL ANALYTICS
# ------------------------------------------------------------------------------

@router.get("/analytics/revenue", response_model=AdminRevenueAnalyticsResponse)
async def get_admin_revenue_analytics(
    days: int = Query(default=30, ge=1, le=365),
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_ANALYTICS)),
    db: AsyncSession = Depends(get_db),
):
    """Returns accurate financial accounting: gross collected, refunds, net revenue, MRR, ARR, and real SQL timelines."""
    # 1. Gross collected payments (includes currently captured, authorized, and formerly captured->refunded)
    gross_paise = (await db.execute(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.payment_status.in_([
                PaymentStatus.CAPTURED.value,
                PaymentStatus.AUTHORIZED.value,
                PaymentStatus.REFUNDED.value,
            ])
        )
    )).scalar_one() or 0

    # 2. Total refunds
    refunds_paise = (await db.execute(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.payment_status == PaymentStatus.REFUNDED.value
        )
    )).scalar_one() or 0

    net_paise = max(0, gross_paise - refunds_paise)
    gross_rupees = round(gross_paise / 100.0, 2)
    refunds_rupees = round(refunds_paise / 100.0, 2)
    net_rupees = round(net_paise / 100.0, 2)

    usd_rate = 87.0  # ₹87/USD
    gross_usd = round(gross_rupees / usd_rate, 2)
    net_usd = round(net_rupees / usd_rate, 2)

    # Paying customers count
    paying_users = (await db.execute(
        select(func.count(func.distinct(Payment.user_id))).where(
            Payment.payment_status.in_([PaymentStatus.CAPTURED.value, PaymentStatus.REFUNDED.value])
        )
    )).scalar_one() or 0

    # Active paid subscriptions
    active_paid_subs = (await db.execute(
        select(func.count(Subscription.id)).where(
            Subscription.status == SubscriptionStatus.ACTIVE.value,
            Subscription.plan_id != "FREE"
        )
    )).scalar_one() or 0

    # Total payment attempts and success rate
    total_payments = (await db.execute(select(func.count(Payment.id)))).scalar_one() or 0
    successful_payments = (await db.execute(
        select(func.count(Payment.id)).where(
            Payment.payment_status.in_([PaymentStatus.CAPTURED.value, PaymentStatus.REFUNDED.value])
        )
    )).scalar_one() or 0
    success_rate = round((successful_payments / total_payments * 100), 2) if total_payments > 0 else 100.0

    # Real revenue breakdown by plan from captured/refunded payments
    plan_payments = (await db.execute(
        select(
            func.coalesce(Payment.plan_id, Subscription.plan_id, "UNSPECIFIED").label("resolved_plan"),
            func.count(Payment.id).label("payment_count"),
            func.coalesce(func.sum(Payment.amount), 0).label("revenue_paise"),
        )
        .outerjoin(Subscription, Subscription.id == Payment.subscription_id)
        .where(Payment.payment_status.in_([PaymentStatus.CAPTURED.value, PaymentStatus.AUTHORIZED.value]))
        .group_by("resolved_plan")
    )).all()

    revenue_by_plan = [
        {
            "plan": row.resolved_plan or "UNSPECIFIED",
            "revenue_rupees": round((row.revenue_paise or 0) / 100.0, 2),
            "count": row.payment_count or 0,
        }
        for row in plan_payments
    ]

    # Normalized MRR from active paid subscriptions scaled by billing_interval
    active_sub_plans = (await db.execute(
        select(Plan.price, Plan.billing_interval)
        .join(Subscription, Plan.id == Subscription.plan_id)
        .where(
            Subscription.status == SubscriptionStatus.ACTIVE.value,
            Subscription.plan_id != "FREE",
        )
    )).all()

    interval_multipliers = {
        "DAY": 30.0,
        "WEEK": 30.0 / 7.0,
        "MONTH": 1.0,
        "YEAR": 1.0 / 12.0,
    }
    mrr_paise = 0.0
    for price_paise, b_interval in active_sub_plans:
        mult = interval_multipliers.get((b_interval or "MONTH").upper(), 1.0)
        mrr_paise += (price_paise or 0) * mult
    estimated_mrr_rupees = round(mrr_paise / 100.0, 2)
    estimated_arr_rupees = round(estimated_mrr_rupees * 12.0, 2)

    # Real SQL daily revenue timeline over requested window
    cutoff = utc_now() - timedelta(days=days)
    recent_payments = (await db.execute(
        select(Payment.created_at, Payment.amount)
        .where(
            Payment.created_at >= cutoff,
            Payment.payment_status.in_([PaymentStatus.CAPTURED.value, PaymentStatus.AUTHORIZED.value]),
        )
        .order_by(Payment.created_at.asc())
    )).all()

    daily_buckets: Dict[str, Dict[str, Any]] = {}
    for p_created_at, p_amount in recent_payments:
        day_str = p_created_at.strftime("%Y-%m-%d")
        bucket = daily_buckets.setdefault(day_str, {"date": day_str, "amount_paise": 0, "payment_count": 0})
        bucket["amount_paise"] += p_amount or 0
        bucket["payment_count"] += 1

    timeline = [
        {
            "date": day,
            "amount_rupees": round(b["amount_paise"] / 100.0, 2),
            "payment_count": b["payment_count"],
        }
        for day, b in sorted(daily_buckets.items())
    ]

    return AdminRevenueAnalyticsResponse(
        gross_collected_rupees=gross_rupees,
        total_refunds_rupees=refunds_rupees,
        net_revenue_rupees=net_rupees,
        gross_collected_usd=gross_usd,
        net_revenue_usd=net_usd,
        total_paying_customers=paying_users,
        active_paid_subscriptions=active_paid_subs,
        payment_success_rate=success_rate,
        estimated_mrr_rupees=estimated_mrr_rupees,
        estimated_arr_rupees=estimated_arr_rupees,
        revenue_by_plan=revenue_by_plan,
        daily_revenue_timeline=timeline,
    )


# ------------------------------------------------------------------------------
# GRANULAR AI USAGE & COST CONTROL ANALYTICS
# ------------------------------------------------------------------------------

@router.get("/analytics/ai-detailed", response_model=AdminAIDetailedCostResponse)
async def get_admin_ai_detailed_cost(
    days: int = Query(default=30, ge=1, le=365),
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_ANALYTICS)),
    db: AsyncSession = Depends(get_db),
):
    """Provides granular token accounting and exact cost breakdowns using ModelPricingRegistry."""
    cost_report = await AnalyticsQueries.get_detailed_cost_report(db, days=days)
    active_prov = ProviderManager.get_default_provider_name()
    active_model = ProviderManager.get_default_model_name() or "default"

    return AdminAIDetailedCostResponse(
        total_tokens_consumed=cost_report["total_tokens"],
        estimated_total_cost_usd=cost_report["total_cost_usd"],
        estimated_total_cost_inr=cost_report["total_cost_inr"],
        active_primary_provider=active_prov,
        active_primary_model=active_model,
        cost_by_model=cost_report.get("by_model", []),
        cost_by_feature=cost_report.get("by_feature", []),
        daily_cost_timeline=cost_report.get("daily_timeline", []),
    )


# ------------------------------------------------------------------------------
# BACKGROUND OPERATIONS & SYSTEM JOBS
# ------------------------------------------------------------------------------

@router.get("/jobs", response_model=List[AdminBackgroundJobDTO])
async def list_admin_background_jobs(
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_ANALYTICS)),
    db: AsyncSession = Depends(get_db),
):
    """Provides live visibility into operational background tasks, Redis TTL storage, and DB sessions."""
    from datetime import datetime
    from app.services.platform_settings import get_job_run
    from app.services.upstash_service import UpstashRedisService, _in_memory_task_store

    now = utc_now()
    rollup_meta = await get_job_run("job_analytics_daily_rollup")
    redis_status = await UpstashRedisService.check_connection()

    active_sessions = (await db.execute(
        select(func.count(UserSession.id)).where(UserSession.session_status == SessionStatus.ACTIVE.value)
    )).scalar_one() or 0
    expired_sessions = (await db.execute(
        select(func.count(UserSession.id)).where(UserSession.expires_at < now, UserSession.session_status == SessionStatus.ACTIVE.value)
    )).scalar_one() or 0

    rollup_last_run = None
    rollup_duration = None
    rollup_status = "SCHEDULED"
    rollup_details: Dict[str, Any] = {"target_table": "analytics_daily_aggregates", "interval_hours": 24}
    if rollup_meta:
        try:
            rollup_last_run = datetime.fromisoformat(rollup_meta["last_run_at"])
        except Exception:
            rollup_last_run = None
        rollup_duration = rollup_meta.get("duration_ms")
        rollup_status = rollup_meta.get("status", "COMPLETED")
        rollup_details.update(rollup_meta.get("details", {}))

    return [
        AdminBackgroundJobDTO(
            id="job_analytics_daily_rollup",
            name="Daily Analytics Aggregation Rollup",
            schedule="0 0 * * * (Every 24h)",
            status=rollup_status,
            last_run_at=rollup_last_run,
            next_run_at=now + timedelta(hours=24),
            duration_ms=rollup_duration,
            details=rollup_details,
        ),
        AdminBackgroundJobDTO(
            id="job_ephemeral_redis_cleanup",
            name="Upstash Ephemeral Task Memory TTL Sweeper",
            schedule="Automatic Redis EX / In-Memory Pruner",
            status="ACTIVE" if redis_status.get("available") else "FALLBACK_LOCAL",
            last_run_at=now,
            next_run_at=None,
            duration_ms=redis_status.get("latency_ms"),
            details={
                "redis_available": bool(redis_status.get("available")),
                "local_cached_tasks": len(_in_memory_task_store),
                "storage_mode": "redis_primary" if UpstashRedisService._is_redis_configured() else "in_memory",
            },
        ),
        AdminBackgroundJobDTO(
            id="job_expired_session_sweeper",
            name="Device Session Lifecycle Tracker",
            schedule="On Session Refresh / Expiration",
            status="ACTIVE",
            last_run_at=now,
            next_run_at=None,
            duration_ms=None,
            details={
                "active_sessions": active_sessions,
                "pending_expiry_cleanup": expired_sessions,
            },
        ),
    ]


# ------------------------------------------------------------------------------
# PLATFORM SETTINGS & GOVERNANCE
# ------------------------------------------------------------------------------

@router.get("/settings", response_model=AdminSettingsDTO)
async def get_admin_settings(
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_FEATURE_FLAGS)),
    db: AsyncSession = Depends(get_db),
):
    """Reads global platform settings and maintenance flags."""
    flag_q = select(FeatureFlag).where(FeatureFlag.key == "global_platform_settings")
    flag = (await db.execute(flag_q)).scalars().first()
    if not flag or not flag.description:
        return AdminSettingsDTO(
            maintenance_mode=False,
            announcement_banner=None,
            daily_ai_request_global_cap=100000,
            allow_new_registrations=True,
            updated_at=utc_now(),
        )

    try:
        data = json.loads(flag.description)
        return AdminSettingsDTO(
            maintenance_mode=data.get("maintenance_mode", False),
            announcement_banner=data.get("announcement_banner"),
            daily_ai_request_global_cap=data.get("daily_ai_request_global_cap", 100000),
            allow_new_registrations=data.get("allow_new_registrations", True),
            updated_at=flag.updated_at or flag.created_at,
        )
    except Exception:
        return AdminSettingsDTO(
            maintenance_mode=False,
            announcement_banner=None,
            daily_ai_request_global_cap=100000,
            allow_new_registrations=True,
            updated_at=utc_now(),
        )


@router.put("/settings", response_model=AdminSettingsDTO)
async def update_admin_settings(
    payload: AdminSettingsDTO,
    request: Request,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_FEATURE_FLAGS)),
    db: AsyncSession = Depends(get_db),
):
    """Updates global platform settings, emergency maintenance mode, and announcements. Audited."""
    flag_q = select(FeatureFlag).where(FeatureFlag.key == "global_platform_settings")
    flag = (await db.execute(flag_q)).scalars().first()

    settings_json = json.dumps({
        "maintenance_mode": payload.maintenance_mode,
        "announcement_banner": payload.announcement_banner,
        "daily_ai_request_global_cap": payload.daily_ai_request_global_cap,
        "allow_new_registrations": payload.allow_new_registrations,
    })

    if not flag:
        flag = FeatureFlag(
            key="global_platform_settings",
            name="Global Platform Settings",
            description=settings_json,
            is_enabled=True,
            target_audience="all",
            created_by_id=admin.id,
        )
        db.add(flag)
    else:
        flag.description = settings_json
        flag.updated_at = utc_now()

    await db.commit()

    from app.services.platform_settings import update_cached_platform_settings
    await update_cached_platform_settings({
        "maintenance_mode": payload.maintenance_mode,
        "announcement_banner": payload.announcement_banner,
        "daily_ai_request_global_cap": payload.daily_ai_request_global_cap,
        "allow_new_registrations": payload.allow_new_registrations,
    })

    await AuditService.log_admin_action(
        db=db,
        admin_user=admin,
        action="UPDATE_PLATFORM_SETTINGS",
        resource_type="settings",
        resource_id="global",
        details={
            "maintenance_mode": payload.maintenance_mode,
            "announcement_banner": payload.announcement_banner,
        },
        request=request,
    )

    return payload


def _build_admin_extension_config_dto(
    raw_overrides: Dict[str, Any],
    is_enabled: bool,
    updated_at: Any,
) -> AdminExtensionConfigDTO:
    from app.api.routes.extension_config import (
        DEFAULT_DOM_SELECTORS,
        get_default_model_remaps,
        merge_dom_selectors,
    )
    from app.core.config import settings

    default_remaps = get_default_model_remaps()
    effective_remaps = dict(default_remaps)
    if isinstance(raw_overrides.get("model_remaps"), dict):
        effective_remaps.update(raw_overrides["model_remaps"])

    effective_selectors = merge_dom_selectors(raw_overrides.get("dom_selectors"))
    latest_ver = str(raw_overrides.get("latest_version") or settings.LATEST_EXTENSION_VERSION or "1.0.0")
    min_ver = str(raw_overrides.get("minimum_supported_version") or settings.MIN_SUPPORTED_EXTENSION_VERSION or "1.0.0")
    download_url = (
        raw_overrides.get("download_url")
        or settings.EXTENSION_DOWNLOAD_URL
        or f"{settings.FRONTEND_URL.rstrip('/')}/downloads/fastac-extension.zip"
    )
    release_notes = str(
        raw_overrides.get("release_notes")
        or "Live AI model updates and reliability improvements."
    )
    announcement = raw_overrides.get("announcement")

    return AdminExtensionConfigDTO(
        is_enabled=is_enabled,
        latest_version=latest_ver,
        minimum_supported_version=min_ver,
        download_url=download_url,
        release_notes=release_notes,
        announcement=announcement,
        model_remaps=effective_remaps,
        dom_selectors=effective_selectors,
        default_selectors=DEFAULT_DOM_SELECTORS,
        default_model_remaps=default_remaps,
        updated_at=updated_at or utc_now(),
    )


@router.get("/extension-config", response_model=AdminExtensionConfigDTO)
async def get_admin_extension_config(
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_FEATURE_FLAGS)),
    db: AsyncSession = Depends(get_db),
):
    """Reads extension OTA release config, model deprecation remaps, and DOM selector overrides."""
    from app.api.routes.extension_config import load_ota_flag_record

    raw_overrides, is_enabled, updated_at = await load_ota_flag_record(db)
    return _build_admin_extension_config_dto(raw_overrides, is_enabled, updated_at)


@router.put("/extension-config", response_model=AdminExtensionConfigDTO)
async def update_admin_extension_config(
    payload: AdminExtensionConfigUpdateRequest,
    request: Request,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_FEATURE_FLAGS)),
    db: AsyncSession = Depends(get_db),
):
    """Updates extension OTA version gates, remaps, and remote DOM selectors with immediate Redis invalidation."""
    from app.api.routes.extension_config import invalidate_and_publish_ota_overrides

    ota_dict: Dict[str, Any] = {
        "latest_version": payload.latest_version,
        "minimum_supported_version": payload.minimum_supported_version,
        "download_url": payload.download_url,
        "release_notes": (payload.release_notes or "").strip() or "Live AI model updates and reliability improvements.",
        "announcement": (payload.announcement or "").strip() or None,
        "model_remaps": payload.model_remaps,
        "dom_selectors": payload.dom_selectors,
    }
    ota_json = json.dumps(ota_dict)

    flag_q = select(FeatureFlag).where(FeatureFlag.key == "extension_ota_config")
    flag = (await db.execute(flag_q)).scalars().first()
    now_ts = utc_now()

    if not flag:
        flag = FeatureFlag(
            key="extension_ota_config",
            name="Extension OTA Config",
            description=ota_json,
            is_enabled=payload.is_enabled,
            target_audience="all",
            created_by_id=admin.id,
        )
        db.add(flag)
    else:
        flag.description = ota_json
        flag.is_enabled = payload.is_enabled
        flag.updated_at = now_ts

    await db.commit()
    await db.refresh(flag)

    await invalidate_and_publish_ota_overrides(ota_dict, is_enabled=payload.is_enabled)

    await AuditService.log_admin_action(
        db=db,
        admin_user=admin,
        action="UPDATE_EXTENSION_OTA_CONFIG",
        resource_type="extension_ota",
        resource_id="extension_ota_config",
        details={
            "is_enabled": payload.is_enabled,
            "latest_version": payload.latest_version,
            "minimum_supported_version": payload.minimum_supported_version,
            "remap_count": len(payload.model_remaps),
            "selector_platforms": list(payload.dom_selectors.keys()),
        },
        request=request,
    )

    return _build_admin_extension_config_dto(ota_dict, payload.is_enabled, flag.updated_at or flag.created_at)


# ------------------------------------------------------------------------------
# FEATURE FLAGS & DYNAMIC ROLLOUTS
# ------------------------------------------------------------------------------

@router.get("/features", response_model=List[AdminFeatureFlagDTO])
async def list_admin_feature_flags(
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_FEATURE_FLAGS)),
    db: AsyncSession = Depends(get_db),
):
    """Lists all registered feature flags and rollout targets."""
    res = await db.execute(select(FeatureFlag).order_by(FeatureFlag.name.asc()))
    flags = list(res.scalars().all())

    # Seed defaults if empty
    if not flags:
        default_flags = [
            FeatureFlag(
                key="multimodal_diagram_explainer",
                name="Multimodal Diagram Explainer",
                description="Vision model diagram & whiteboard architecture analysis",
                is_enabled=True,
                target_audience="all",
                rollout_percentage=100,
                created_by_id=admin.id,
            ),
            FeatureFlag(
                key="hybrid_agentic_compiler",
                name="Hybrid Agentic Compiler",
                description="Subprocess compiler execution with agentic self-repair",
                is_enabled=True,
                target_audience="all",
                rollout_percentage=100,
                created_by_id=admin.id,
            ),
            FeatureFlag(
                key="deepseek_r1_reasoning_mode",
                name="DeepSeek R1 Reasoning Display",
                description="Expose step-by-step thinking tokens in response stream",
                is_enabled=True,
                target_audience="subscribers_only",
                minimum_plan="PLAN_CORE_PASS",
                rollout_percentage=100,
                created_by_id=admin.id,
            ),
            FeatureFlag(
                key="extension_side_panel_v2",
                name="Chrome Extension Side Panel v2",
                description="Optimized Chrome side panel with persistent state synchronization",
                is_enabled=True,
                target_audience="all",
                rollout_percentage=100,
                created_by_id=admin.id,
            ),
        ]
        for f in default_flags:
            db.add(f)
        await db.commit()
        for f in default_flags:
            await db.refresh(f)
        flags = default_flags

    return [
        AdminFeatureFlagDTO(
            id=f.id,
            key=f.key,
            name=f.name,
            description=f.description,
            is_enabled=f.is_enabled,
            target_audience=f.target_audience,
            minimum_plan=f.minimum_plan,
            rollout_percentage=f.rollout_percentage,
            created_at=f.created_at,
            updated_at=f.updated_at,
        )
        for f in flags
    ]


@router.put("/features/{flag_id}", response_model=AdminFeatureFlagDTO)
async def update_admin_feature_flag(
    flag_id: str,
    payload: AdminFeatureFlagUpdateRequest,
    request: Request,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_FEATURE_FLAGS)),
    db: AsyncSession = Depends(get_db),
):
    """Updates status or rollout configuration of a feature flag."""
    res = await db.execute(select(FeatureFlag).where(FeatureFlag.id == flag_id))
    flag = res.scalar_one_or_none()
    if not flag:
        raise HTTPException(status_code=404, detail="Feature flag not found")

    old_state = {
        "is_enabled": flag.is_enabled,
        "rollout_percentage": flag.rollout_percentage,
        "target_audience": flag.target_audience,
    }

    if payload.is_enabled is not None:
        flag.is_enabled = payload.is_enabled
    if payload.rollout_percentage is not None:
        flag.rollout_percentage = payload.rollout_percentage
    if payload.target_audience is not None:
        flag.target_audience = payload.target_audience
    if payload.description is not None:
        flag.description = payload.description

    flag.updated_at = utc_now()
    await db.commit()
    await db.refresh(flag)

    await AuditService.log_admin_action(
        db=db,
        admin_user=admin,
        action="UPDATE_FEATURE_FLAG",
        resource_type="feature_flag",
        resource_id=flag.id,
        details={"key": flag.key, "old": old_state, "new": payload.model_dump(exclude_unset=True)},
        request=request,
    )

    return AdminFeatureFlagDTO(
        id=flag.id,
        key=flag.key,
        name=flag.name,
        description=flag.description,
        is_enabled=flag.is_enabled,
        target_audience=flag.target_audience,
        minimum_plan=flag.minimum_plan,
        rollout_percentage=flag.rollout_percentage,
        created_at=flag.created_at,
        updated_at=flag.updated_at,
    )


@router.put("/plans/{plan_id}", response_model=PlanResponse)
async def update_admin_plan(
    plan_id: str,
    payload: AdminPlanUpdateRequest,
    request: Request,
    admin: User = Depends(require_admin_permission(AdminPermission.MANAGE_SUBSCRIPTIONS)),
    db: AsyncSession = Depends(get_db),
):
    """Updates plan pricing, quotas, limits, or feature entitlements without code edits. Audited."""
    plan = await db.get(Plan, plan_id)
    if not plan:
        raise HTTPException(status_code=404, detail=f"Plan '{plan_id}' not found.")

    before = {
        "price": plan.price,
        "ai_usage_limit": plan.ai_usage_limit,
        "device_limit": plan.device_limit,
        "concurrent_session_limit": plan.concurrent_session_limit,
        "active": plan.active,
    }

    if payload.name is not None:
        plan.name = payload.name.strip()
    if payload.description is not None:
        plan.description = payload.description.strip()
    if payload.price is not None:
        plan.price = int(payload.price)
    if payload.device_limit is not None:
        plan.device_limit = int(payload.device_limit)
    if payload.concurrent_session_limit is not None:
        plan.concurrent_session_limit = int(payload.concurrent_session_limit)
    if payload.ai_usage_limit is not None:
        plan.ai_usage_limit = int(payload.ai_usage_limit)
    if payload.feature_entitlements is not None:
        cleaned_ents = [e.strip() for e in payload.feature_entitlements if isinstance(e, str) and e.strip()]
        plan.feature_entitlements = json.dumps(cleaned_ents)
    if payload.active is not None:
        plan.active = bool(payload.active)

    await db.commit()
    await db.refresh(plan)

    from app.services.auth_cache import AuthCache
    await AuthCache.invalidate_plans()

    await AuditService.log_admin_action(
        db=db,
        admin_user=admin,
        action="PLAN_UPDATED",
        resource_type="plan",
        resource_id=plan.id,
        details={"before": before, "after": payload.model_dump(exclude_unset=True)},
        request=request,
    )

    return PlanResponse(
        id=plan.id,
        name=plan.name,
        description=plan.description,
        price=plan.price,
        currency=plan.currency,
        billing_interval=plan.billing_interval,
        device_limit=plan.device_limit,
        concurrent_session_limit=plan.concurrent_session_limit,
        ai_usage_limit=plan.ai_usage_limit,
        feature_entitlements=json.loads(plan.feature_entitlements) if plan.feature_entitlements else [],
        active=plan.active,
    )


@router.get("/metrics")
async def get_admin_runtime_metrics(
    admin: User = Depends(require_admin_permission(AdminPermission.VIEW_ANALYTICS)),
):
    """Returns real-time HTTP, cache, AI gateway, telemetry queue, and DB pool metrics."""
    from app.core.metrics import metrics
    return metrics.snapshot_json()



