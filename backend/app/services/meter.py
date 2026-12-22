"""Reserve the account's single AI slot, settle only completed managed requests."""
from datetime import timedelta
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select, func
from app.db.base import ensure_utc, utc_now
from app.db.session import async_session_factory
from app.models.subscription import UsageRecord, Subscription
from app.services.access import CORE, IST, day, lock_state, check_hold, verify_proof


def bucket(plan_id, feature):
    return {"PLAN_AUTOPILOT_PASS": "auto:", CORE: "core:"}.get(plan_id, "") + feature


async def daily_count(db, uid, plan_id, today):
    prefix = bucket(plan_id, "")
    match = UsageRecord.feature_name.startswith(prefix) if prefix else ~UsageRecord.feature_name.contains(":")
    return await db.scalar(select(func.coalesce(func.sum(UsageRecord.request_count), 0)).where(
        UsageRecord.user_id == uid, UsageRecord.date == today, match))


async def reserve(db, request, user, sub, plan, byok):
    state = await lock_state(db, user.id)
    now = utc_now()
    check_hold(state, now)
    if state.lease and ensure_utc(state.lease_until) > now:
        raise HTTPException(429, "Another AI request is running on this account.", headers={"Retry-After": "2"})
    current = await db.scalar(select(Subscription.id).where(
        Subscription.id == sub.id, Subscription.status == "ACTIVE",
        Subscription.current_period_end > now, Subscription.plan_id == plan.id))
    if not current:
        raise HTTPException(409, "Pass changed. Refresh your subscription and retry.")
    await verify_proof(request, db, user.id, request.state.fastac_user_session[1])
    local = now.astimezone(IST)
    reset = local.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
    core_start = None
    if plan.id == CORE:
        start = ensure_utc(state.core_start or sub.current_period_start)
        core_start = start + timedelta(days=max(0, (now-start).days))
        if core_start != ensure_utc(state.core_start):
            state.core_start, state.core_used = core_start, 0
        used = state.core_used
        reset = min(core_start + timedelta(days=1), ensure_utc(sub.current_period_end))
    else:
        used = await daily_count(db, user.id, plan.id, day(now))
    if not byok and used >= plan.ai_usage_limit:
        # Persist the verified installation timestamp so this signed request cannot be replayed.
        await db.commit()
        raise HTTPException(429, detail={
            "code": "QUOTA_EXCEEDED", "limit": plan.ai_usage_limit, "plan": plan.id,
            "detail": "Core pass quota exhausted." if plan.id == CORE else "Daily quota reached. Resets at midnight IST.",
        }, headers={"Retry-After": str(max(1, int((reset-now).total_seconds())))})
    lease = str(uuid4())
    state.lease, state.lease_until = lease, now + timedelta(minutes=10)
    await db.commit()
    return lease, day(now), core_start


async def settle(uid, plan_id, feature, reservation, charge):
    lease, today, core_start = reservation
    async with async_session_factory() as db:
        state = await lock_state(db, uid)
        if state.lease != lease:
            return
        if charge:
            if core_start and ensure_utc(state.core_start) == core_start:
                state.core_used += 1
            name = bucket(plan_id, feature)
            record = await db.scalar(select(UsageRecord).where(
                UsageRecord.user_id == uid, UsageRecord.date == today, UsageRecord.feature_name == name))
            if record:
                record.request_count += 1
                record.last_request_at = utc_now()
            else:
                db.add(UsageRecord(user_id=uid, date=today, feature_name=name, request_count=1))
        state.lease = state.lease_until = None
        await db.commit()
