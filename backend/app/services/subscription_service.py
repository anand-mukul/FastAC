"""
FastAC — Subscription Service (Layer 4 Server-Side Verification)
Handles plan lookups, active subscription lifecycle, plan switches, and subscription expiration.
"""

import asyncio
import json
import time
import zlib
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Tuple
from sqlalchemy import select, and_, text
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import HTTPException, status

from app.core.config import settings
from app.db.base import utc_now, ensure_utc
from app.models.user import User
from app.models.subscription import Plan, Subscription, UsageRecord
from app.models.enums import SubscriptionStatus, PlanTier, UserRole
from app.schemas.payment import SubscriptionResponse


_plans_cache: Optional[List[Plan]] = None
_plans_cached_at: float = 0.0
_free_sub_locks: Dict[str, asyncio.Lock] = {}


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
            "autopilot", "one_click_insert", "byok", "project_intelligence", "admin"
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

        # Check short-TTL Redis subscription cache before querying DB
        from app.services.auth_cache import AuthCache

        sub = await AuthCache.get_subscription(user_id)
        from_cache = sub is not None
        if not from_cache:
            query = (
                select(Subscription)
                .where(Subscription.user_id == user_id)
                .order_by(Subscription.created_at.desc())
            )
            result = await db.execute(query)
            sub = result.scalars().first()

        # Always check period expiration even when hydrated from cache (eliminates 60s expiry grace)
        if sub and (sub.status or "").upper() == SubscriptionStatus.ACTIVE.value:
            period_end = ensure_utc(sub.current_period_end)
            if (sub.plan_id or "").upper() not in ("FREE", "FREE_TIER") and period_end and period_end <= now:
                if from_cache:
                    db_sub = (
                        await db.execute(select(Subscription).where(Subscription.id == sub.id))
                    ).scalars().first()
                    if db_sub:
                        db_sub.status = SubscriptionStatus.EXPIRED.value
                        await db.commit()
                else:
                    sub.status = SubscriptionStatus.EXPIRED.value
                    await db.commit()
                await AuthCache.invalidate_subscription(user_id)
                sub = None

        if not sub or (sub.status or "").upper() != SubscriptionStatus.ACTIVE.value:
            # Serialize fallback Free subscription creation per user across async tasks and DB workers
            if len(_free_sub_locks) > 1000:
                _free_sub_locks.clear()
            user_lock = _free_sub_locks.setdefault(user_id, asyncio.Lock())
            async with user_lock:
                bind = None
                try:
                    bind = db.get_bind()
                except Exception:
                    bind = None
                if bind is not None and bind.dialect.name == "postgresql":
                    lock_key = zlib.crc32(user_id.encode("utf-8")) & 0x7FFFFFFF
                    await db.execute(text("SELECT pg_advisory_xact_lock(:lk)"), {"lk": lock_key})

                recheck_res = await db.execute(
                    select(Subscription)
                    .where(
                        and_(
                            Subscription.user_id == user_id,
                            Subscription.status == SubscriptionStatus.ACTIVE.value,
                        )
                    )
                    .order_by(Subscription.created_at.desc())
                )
                sub = recheck_res.scalars().first()
                if not sub:
                    # Provision free subscription
                    free_plan = await cls.get_plan_by_id(db, PlanTier.FREE.value)
                    if not free_plan:
                        free_plan = await cls.get_plan_by_id(db, "free")
                    if not free_plan:
                        raise HTTPException(
                            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                            detail="Default Free plan is not seeded in database.",
                        )

                    # 10 years duration for free tier
                    period_end = now + timedelta(days=3650)
                    sub = Subscription(
                        user_id=user_id,
                        plan_id=free_plan.id,
                        billing_provider="system",
                        status=SubscriptionStatus.ACTIVE.value,
                        current_period_start=now,
                        current_period_end=period_end,
                        cancel_at_period_end=False,
                    )
                    db.add(sub)
                    await db.commit()
                    await db.refresh(sub)

        # Load associated plan
        plan = await cls.get_plan_by_id(db, sub.plan_id)
        if not plan:
            plan = await cls.get_plan_by_id(db, PlanTier.FREE.value) or await cls.get_plan_by_id(db, "free")

        if not from_cache and sub:
            await AuthCache.set_subscription(user_id, sub)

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

        # Deactivate previous active subscriptions while preserving unexpired renewal / prorated upgrade value
        old_subs_q = select(Subscription).where(
            and_(Subscription.user_id == user_id, Subscription.status == SubscriptionStatus.ACTIVE.value)
        )
        old_subs_res = await db.execute(old_subs_q)
        active_same = None
        prorated_bonus_seconds = 0
        for s in old_subs_res.scalars().all():
            s_end = ensure_utc(s.current_period_end)
            if s.plan_id == plan.id and s_end and s_end > now:
                active_same = s
            elif (
                s.plan_id != plan.id
                and (s.plan_id or "").upper() not in ("FREE", "FREE_TIER")
                and s_end
                and s_end > now
                and plan.price > 0
            ):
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
            s.status = SubscriptionStatus.EXPIRED.value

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
        )
        db.add(new_sub)
        await db.commit()
        await db.refresh(new_sub)
        from app.services.auth_cache import AuthCache
        await AuthCache.invalidate_subscription(user_id)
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
        """Counts all AI requests consumed by user today (UTC date)."""
        today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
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
        usage_today = await cls.get_usage_today(db, user_id)

        if user and (user.role or "").upper() == UserRole.ADMIN.value:
            return SubscriptionResponse(
                id=sub.id,
                plan_id=PlanTier.PLAN_AUTOPILOT_PASS.value,
                plan_name="Admin AutoPilot Pass",
                billing_provider="internal",
                status=SubscriptionStatus.ACTIVE.value,
                current_period_start=sub.current_period_start,
                current_period_end=sub.current_period_end,
                cancel_at_period_end=False,
                device_limit=999,
                concurrent_session_limit=999,
                ai_usage_limit=999999,
                usage_today=usage_today,
                remaining_quota_today=999999,
                entitlements=[
                    "analyze",
                    "explain",
                    "generate",
                    "optimize",
                    "fix",
                    "one_click_insert",
                    "byok",
                    "fast_model",
                    "autopilot",
                ],
            )

        remaining = max(0, plan.ai_usage_limit - usage_today)

        return SubscriptionResponse(
            id=sub.id,
            plan_id=plan.id,
            plan_name=plan.name,
            billing_provider=sub.billing_provider,
            status=sub.status,
            current_period_start=sub.current_period_start,
            current_period_end=sub.current_period_end,
            cancel_at_period_end=sub.cancel_at_period_end,
            device_limit=plan.device_limit,
            concurrent_session_limit=plan.concurrent_session_limit,
            ai_usage_limit=plan.ai_usage_limit,
            usage_today=usage_today,
            remaining_quota_today=remaining,
            entitlements=entitlements,
        )
