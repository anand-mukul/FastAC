"""Reserve the account's single AI slot; consume immutable credit ledger rows only on completed overflow."""
from datetime import timedelta
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select, func
from app.db.base import ensure_utc, utc_now
from app.db.session import async_session_factory
from app.models.access import CreditLedger
from app.models.subscription import UsageRecord, Subscription
from app.services.access import CORE, IST, day, lock_state, check_hold, verify_proof

AUTO = "PLAN_AUTOPILOT_PASS"


def bucket(plan_id, feature):
    return {AUTO: "auto:", CORE: "core:"}.get(plan_id, "") + feature


async def daily_count(db, uid, plan_id, today):
    prefix = bucket(plan_id, "")
    match = UsageRecord.feature_name.startswith(prefix) if prefix else ~UsageRecord.feature_name.contains(":")
    return await db.scalar(select(func.coalesce(func.sum(UsageRecord.request_count), 0)).where(
        UsageRecord.user_id == uid, UsageRecord.date == today, match))


async def get_credit_balance(db, uid) -> int:
    total = await db.scalar(select(func.coalesce(func.sum(CreditLedger.delta), 0)).where(CreditLedger.user_id == uid))
    return int(total or 0)


def _window_state(state, sub, now, start_attr, used_attr, window_days):
    stored_start = getattr(state, start_attr)
    start = ensure_utc(stored_start or sub.current_period_start)
    elapsed_windows = max(0, (now - start).days // window_days)
    win_start = start + timedelta(days=elapsed_windows * window_days)
    if stored_start is None or win_start != ensure_utc(stored_start):
        setattr(state, start_attr, win_start)
        setattr(state, used_attr, 0)
    used = int(getattr(state, used_attr) or 0)
    reset = min(win_start + timedelta(days=window_days), ensure_utc(sub.current_period_end))
    return win_start, used, reset


async def reserve(db, request, user, sub, plan):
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
    window_start = None
    window_key = None
    if plan.id == CORE:
        window_start, used, reset = _window_state(state, sub, now, "core_start", "core_used", 1)
        window_key = "core"
    elif plan.id == AUTO:
        window_start, used, reset = _window_state(state, sub, now, "auto_start", "auto_used", 7)
        window_key = "auto"
    else:
        used = await daily_count(db, user.id, plan.id, day(now))

    source = "plan"
    if used >= plan.ai_usage_limit:
        credit_balance = await get_credit_balance(db, user.id) if plan.id in (CORE, AUTO) else 0
        if credit_balance >= 1:
            source = "credit"
        else:
            await db.commit()
            msg = (
                "Core pass quota exhausted." if plan.id == CORE
                else "AutoPilot pass quota exhausted." if plan.id == AUTO
                else "Daily quota reached. Resets at midnight IST."
            )
            raise HTTPException(429, detail={
                "code": "QUOTA_EXCEEDED", "limit": plan.ai_usage_limit, "plan": plan.id,
                "detail": msg,
            }, headers={"Retry-After": str(max(1, int((reset - now).total_seconds())))})

    lease = str(uuid4())
    state.lease, state.lease_until = lease, now + timedelta(minutes=10)
    await db.commit()
    return lease, day(now), window_start, window_key, source


async def settle(uid, plan_id, feature, reservation, charge):
    lease, today, window_start, window_key, source = reservation
    async with async_session_factory() as db:
        state = await lock_state(db, uid)
        if state.lease != lease:
            return
        if charge:
            if source == "credit":
                if db.get_bind().dialect.name == "postgresql":
                    from sqlalchemy.dialects.postgresql import insert
                else:
                    from sqlalchemy.dialects.sqlite import insert
                await db.execute(insert(CreditLedger).values(
                    id=str(uuid4()), user_id=uid, delta=-1, entry_type="CONSUME",
                    idempotency_key=f"consume:{lease}", note=feature, created_at=utc_now(),
                ).on_conflict_do_nothing(index_elements=["idempotency_key"]))
                name = f"credit:{feature}"
            else:
                if window_key == "core" and ensure_utc(state.core_start) == window_start:
                    state.core_used += 1
                elif window_key == "auto" and ensure_utc(state.auto_start) == window_start:
                    state.auto_used += 1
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
