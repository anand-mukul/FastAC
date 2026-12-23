"""
FastAC — Subscription Service (Layer 4 Server-Side Verification)
Handles plan lookups, active subscription lifecycle, plan switches, and subscription expiration.
"""

import json
import time
from datetime import timedelta
from typing import List, Optional, Tuple
from sqlalchemy import select, and_
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import HTTPException, status

from app.core.config import settings
from app.services.access import day, CORE, lock_state, reconcile
from app.models.access import AccessState
from app.db.base import utc_now, ensure_utc
from app.models.user import User
from app.models.subscription import Plan, Subscription, UsageRecord
from app.models.enums import SubscriptionStatus, PlanTier, UserRole
from app.schemas.payment import SubscriptionResponse


_plans_cache: Optional[List[Plan]] = None
_plans_cached_at: float = 0.0


class SubscriptionService:
    @classmethod
    def invalidate_plans_cache(cls) -> None:
        global _plans_cache, _plans_cached_at
        _plans_cache = None
        _plans_cached_at = 0.0

    @classmethod
    async def get_all_active_plans(cls, db: AsyncSession) -> List[Plan]:
        """Returns all publicly available subscription tiers (short-TTL cached outside tests)."""
        global _plans_cache, _plans_cached_at
        now_ts = time.time()
        if settings.ENVIRONMENT != "test" and _plans_cache is not None and (now_ts - _plans_cached_at) < 60.0:
            return _plans_cache

        query = select(Plan).where(Plan.active == True).order_by(Plan.price.asc())
        result = await db.execute(query)
        rows = list(result.scalars().all())
        if settings.ENVIRONMENT != "test":
            _plans_cache = [
                Plan(
                    id=p.id,
                    name=p.name,
                    description=p.description,
                    price=p.price,
                    currency=p.currency,
                    billing_interval=p.billing_interval,
                    device_limit=p.device_limit,
                    concurrent_session_limit=p.concurrent_session_limit,
                    ai_usage_limit=p.ai_usage_limit,
                    feature_entitlements=p.feature_entitlements,
                    active=p.active,
                )
                for p in rows
            ]
            _plans_cached_at = now_ts
        return rows

    @classmethod
    def _create_admin_plan(cls) -> Plan:
        all_features = [
            "analyze", "explain", "generate", "optimize", "fix",
            "autopilot", "one_click_insert", "project_intelligence", "admin"
        ]
        return Plan(
            id="ENTERPRISE_ADMIN",
            name="Enterprise Super Admin",
            description="Unlimited platform administration & full AI engine access",
            price=0,
            currency="INR",
            billing_interval="unlimited",
            device_limit=999,
            concurrent_session_limit=999,
            ai_usage_limit=999999,
            feature_entitlements=json.dumps(all_features),
            active=True,
        )

    @classmethod
    async def get_plan_by_id(cls, db: AsyncSession, plan_id: str) -> Optional[Plan]:
        """Retrieves a canonical plan by identifier (FREE, PLAN_CORE_PASS, PLAN_AUTOPILOT_PASS) using L1/Redis cache."""
        if plan_id == "ENTERPRISE_ADMIN":
            return cls._create_admin_plan()

        clean_id = (plan_id or "").strip()
        from app.services.auth_cache import AuthCache

        cached_plan = await AuthCache.get_plan(clean_id)
        if cached_plan is not None:
            return cached_plan

        query = select(Plan).where((Plan.id == clean_id) | (Plan.id == clean_id.upper()))
        result = await db.execute(query)
        plan = result.scalars().first()
        if plan is not None:
            await AuthCache.set_plan(plan, requested_id=clean_id)
        return plan

    @classmethod
    async def get_active_subscription(cls, db: AsyncSession, user_id: str) -> Optional[Subscription]:
        """Returns the active Subscription model for the given user, initializing Free tier if none exists."""
        sub, _ = await cls.get_or_create_user_subscription(db, user_id)
        return sub

    @classmethod
    async def get_or_create_user_subscription(
        cls,
        db: AsyncSession,
        user_id: str,
        user: Optional[User] = None,
    ) -> Tuple[Subscription, Plan]:
        """
        Retrieves the user's active subscription.
        - Platform administrators (ADMIN) automatically receive an Enterprise Admin plan.
        - If subscription period ended, transitions it to expired and initializes a Free subscription.
        - If no subscription exists, safely creates a default lifetime/free subscription under lock.
        """
        now = utc_now()

        if user is None:
            user_res = await db.execute(select(User).where(User.id == user_id))
            user = user_res.scalars().first()
        if user and (user.role or "").upper() == UserRole.ADMIN.value:
            admin_plan = cls._create_admin_plan()
            admin_sub = Subscription(
                id="admin_enterprise_sub",
                user_id=user_id,
                plan_id=admin_plan.id,
                billing_provider="internal",
                status=SubscriptionStatus.ACTIVE.value,
                current_period_start=now,
                current_period_end=now + timedelta(days=36500),
                cancel_at_period_end=False,
            )
            return admin_sub, admin_plan

        from app.services.auth_cache import AuthCache
        active = (select(Subscription).where(Subscription.user_id == user_id,
                  Subscription.status == SubscriptionStatus.ACTIVE.value)
                  .order_by(Subscription.created_at.desc()).limit(1)
                  .execution_options(populate_existing=True))

        def expired(row):
            return (row.plan_id not in ("FREE", "FREE_TIER") and
                    (not row.current_period_end or ensure_utc(row.current_period_end) <= now))

        # Recheck inside the same account lock as payment activation. There must
        # never be an intermediate commit between expiry and the fallback tier.
        sub = await db.scalar(active)
        if not sub or expired(sub):
            await lock_state(db, user_id)
            sub = await db.scalar(active.with_for_update())
            if not sub or expired(sub):
                if sub:
                    sub.status = SubscriptionStatus.EXPIRED.value
                plan = await cls.get_plan_by_id(db, PlanTier.FREE.value)
                if not plan:
                    raise HTTPException(500, "Default Free plan is missing.")
                sub = Subscription(user_id=user_id, plan_id=plan.id, billing_provider="system",
                                   status=SubscriptionStatus.ACTIVE.value, current_period_start=now,
                                   current_period_end=now + timedelta(days=3650), cancel_at_period_end=False)
                await reconcile(db, user_id, plan)
                db.add(sub)
                await db.commit()
                await AuthCache.invalidate_user(user_id)
                return sub, plan
        plan = await cls.get_plan_by_id(db, sub.plan_id)
        if not plan:
            raise HTTPException(503, "Subscription plan unavailable.")
        return sub, plan

    @classmethod
    async def activate_subscription(
        cls,
        db: AsyncSession,
        user_id: str,
        plan_id: str,
        provider: str = "razorpay",
        provider_sub_id: Optional[str] = None,
        duration_days: int = 30,
        payment=None,
    ) -> Subscription:
        """
        Activates or upgrades a user to a target paid plan.
        """
        now = utc_now()
        plan = await cls.get_plan_by_id(db, plan_id)
        if not plan or not plan.active:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid or inactive plan '{plan_id}'.")

        # Determine duration: 1 day for daily plans, 7 days for weekly plans, 30 for monthly, else duration_days
        interval = (plan.billing_interval or "").upper()
        if interval in ("DAY", "DAILY"):
            calc_days = 1
        elif interval in ("WEEK", "WEEKLY"):
            calc_days = 7
        elif interval in ("MONTH", "MONTHLY"):
            calc_days = 30
        else:
            calc_days = duration_days

        state = await lock_state(db, user_id)
        # Deactivate previous active subscriptions while preserving unexpired renewal / prorated upgrade value
        old_subs_q = select(Subscription).where(
            and_(Subscription.user_id == user_id, Subscription.status == SubscriptionStatus.ACTIVE.value)
        )
        old_subs_res = await db.execute(old_subs_q)
        active_same = None
        replaced_sub = None
        prorated_bonus_seconds = 0
        for s in old_subs_res.scalars().all():
            s_end = ensure_utc(s.current_period_end)
            is_unexpired_paid = (
                (s.plan_id or "").upper() not in ("FREE", "FREE_TIER")
                and s_end is not None
                and s_end > now
            )
            if s.plan_id == plan.id and s_end and s_end > now:
                active_same = s
            elif is_unexpired_paid and plan.price > 0:
                old_plan = await cls.get_plan_by_id(db, s.plan_id)
                if old_plan and old_plan.price > 0:
                    old_int = (old_plan.billing_interval or "").upper()
                    old_days = 1 if old_int in ("DAY", "DAILY") else 7 if old_int in ("WEEK", "WEEKLY") else 30
                    rem_sec = (s_end - now).total_seconds()
                    old_rate_per_sec = old_plan.price / (old_days * 86400.0)
                    new_rate_per_sec = plan.price / (calc_days * 86400.0)
                    if new_rate_per_sec > 0:
                        credit_sec = (rem_sec * old_rate_per_sec) / new_rate_per_sec
                        prorated_bonus_seconds = max(
                            prorated_bonus_seconds,
                            min(calc_days * 86400, int(credit_sec)),
                        )
            if is_unexpired_paid and (
                replaced_sub is None or s_end > ensure_utc(replaced_sub.current_period_end)
            ):
                replaced_sub = s
            s.status = SubscriptionStatus.EXPIRED.value

        parent_sub = active_same or replaced_sub
        base_time = ensure_utc(active_same.current_period_end) if active_same else now
        period_end = base_time + timedelta(days=calc_days, seconds=prorated_bonus_seconds)
        new_sub = Subscription(
            user_id=user_id,
            plan_id=plan.id,
            billing_provider=provider,
            provider_subscription_id=provider_sub_id,
            status=SubscriptionStatus.ACTIVE.value,
            current_period_start=now,
            current_period_end=period_end,
            cancel_at_period_end=False,
            replaced_subscription_id=parent_sub.id if parent_sub else None,
            replaced_plan_id=parent_sub.plan_id if parent_sub else None,
            replaced_period_end=ensure_utc(parent_sub.current_period_end) if parent_sub else None,
        )
        if plan.id == CORE and not active_same:
            state.core_start, state.core_used = now, 0
        elif plan.id == "PLAN_AUTOPILOT_PASS" and not active_same:
            state.auto_start, state.auto_used = now, 0
        await reconcile(db, user_id, plan)
        db.add(new_sub)
        await db.flush()
        if payment is not None:
            payment.subscription_id = new_sub.id
        await db.commit()
        await db.refresh(new_sub)
        from app.services.auth_cache import AuthCache
        await AuthCache.invalidate_user(user_id)
        return new_sub

    @classmethod
    async def cancel_subscription(cls, db: AsyncSession, user_id: str) -> Subscription:
        """Sets an active subscription to cancel at period end."""
        sub, plan = await cls.get_or_create_user_subscription(db, user_id)
        if (sub.plan_id or "").upper() in ("FREE", "FREE_TIER"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot cancel Free tier.")

        sub.cancel_at_period_end = True
        await db.commit()
        await db.refresh(sub)
        from app.services.auth_cache import AuthCache
        await AuthCache.invalidate_subscription(user_id)
        return sub

    @classmethod
    async def get_usage_today(cls, db: AsyncSession, user_id: str) -> int:
        """Counts all AI requests consumed by user today (IST date)."""
        today_str = day(utc_now())
        query = select(UsageRecord).where(
            and_(UsageRecord.user_id == user_id, UsageRecord.date == today_str)
        )
        result = await db.execute(query)
        records = result.scalars().all()
        return sum(r.request_count for r in records)

    @classmethod
    async def get_subscription_summary(
        cls,
        db: AsyncSession,
        user_id: str,
        user: Optional[User] = None,
    ) -> SubscriptionResponse:
        """Builds a rich, sanitized subscription and entitlement summary for the user."""
        if user is None:
            user_res = await db.execute(select(User).where(User.id == user_id))
            user = user_res.scalars().first()
        sub, plan = await cls.get_or_create_user_subscription(db, user_id, user=user)
        entitlements = json.loads(plan.feature_entitlements) if plan.feature_entitlements else []
        from app.services.meter import daily_count, get_credit_balance
        credit_balance = await get_credit_balance(db, user_id)
        usage_today = await daily_count(db, user_id, plan.id, day(utc_now()))
        if plan.id == CORE:
            state = await db.get(AccessState, user_id)
            if state and state.core_start:
                usage_today = state.core_used if utc_now() < ensure_utc(state.core_start) + timedelta(days=1) else 0
        elif plan.id == "PLAN_AUTOPILOT_PASS":
            state = await db.get(AccessState, user_id)
            if state and state.auto_start:
                usage_today = state.auto_used if utc_now() < ensure_utc(state.auto_start) + timedelta(days=7) else 0

        if user and (user.role or "").upper() == UserRole.ADMIN.value:
            return SubscriptionResponse(
                id=sub.id,
                plan_id=PlanTier.PLAN_AUTOPILOT_PASS.value,
                plan_name="Admin AutoPilot Pass",
                billing_provider="internal",
                status=SubscriptionStatus.ACTIVE.value,
                current_period_start=ensure_utc(sub.current_period_start),
                current_period_end=ensure_utc(sub.current_period_end),
                cancel_at_period_end=False,
                device_limit=999,
                concurrent_session_limit=999,
                ai_usage_limit=999999,
                usage_today=usage_today,
                remaining_quota_today=999999,
                credit_balance=credit_balance,
                entitlements=[
                    "analyze",
                    "explain",
                    "generate",
                    "optimize",
                    "fix",
                    "one_click_insert",
                    "fast_model",
                    "autopilot",
                    "project_intelligence",
                ],
            )

        remaining = max(0, plan.ai_usage_limit - usage_today)

        return SubscriptionResponse(
            id=sub.id,
            plan_id=plan.id,
            plan_name=plan.name,
            billing_provider=sub.billing_provider,
            status=sub.status,
            current_period_start=ensure_utc(sub.current_period_start),
            current_period_end=ensure_utc(sub.current_period_end),
            cancel_at_period_end=sub.cancel_at_period_end,
            device_limit=plan.device_limit,
            concurrent_session_limit=plan.concurrent_session_limit,
            ai_usage_limit=plan.ai_usage_limit,
            usage_today=usage_today,
            remaining_quota_today=remaining,
            credit_balance=credit_balance,
            entitlements=entitlements,
        )
