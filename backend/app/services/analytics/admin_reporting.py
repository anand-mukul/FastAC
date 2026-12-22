"""Reporting windows use Indian calendar days. All payment arithmetic stays in paise."""
from collections import defaultdict
from datetime import timedelta, timezone

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utc_now
from app.models.subscription import Payment, Subscription
from app.services.access import IST


def period_start(days, now=None):
    today = (now or utc_now()).astimezone(IST).replace(hour=0, minute=0, second=0, microsecond=0)
    return (today - timedelta(days=days - 1)).astimezone(timezone.utc)


def current_pass(now):
    return (Subscription.status == "ACTIVE") & (Subscription.current_period_start <= now) & (
        Subscription.current_period_end > now)


def effective_status(sub, now):
    from app.db.base import ensure_utc
    if sub.status == "ACTIVE" and ensure_utc(sub.current_period_end) <= now:
        return "EXPIRED"
    return sub.status


async def revenue_report(db: AsyncSession, days: int):
    """Group by capture date. Later refunds adjust the original sale's day."""
    now = utc_now()
    start = period_start(days, now)
    at = func.coalesce(Payment.verified_at, Payment.created_at)
    if db.get_bind().dialect.name == "postgresql":
        local_day = func.to_char(func.timezone("Asia/Kolkata", at), "YYYY-MM-DD")
    else:
        local_day = func.date(at, "+330 minutes")
    settled = (Payment.currency == "INR", at >= start, at <= now,
               Payment.payment_status.in_(["CAPTURED", "REFUNDED"]))
    refunded = case((Payment.payment_status == "REFUNDED", Payment.amount), else_=Payment.refunded_amount)
    rows = await db.execute(select(
        local_day.label("sale_date"), Payment.plan_id, func.count(Payment.id),
        func.sum(Payment.amount), func.sum(refunded)
    ).where(*settled).group_by("sale_date", Payment.plan_id))
    daily = {(start.astimezone(IST).date() + timedelta(days=i)).isoformat(): [0, 0] for i in range(days)}
    plans = defaultdict(lambda: [0, 0])
    gross = refunds = captures = 0
    for date, plan_id, count, amount, returned in rows:
        gross += amount
        refunds += returned
        captures += count
        for bucket in (daily[date], plans[plan_id or "Unassigned"]):
            bucket[0] += amount - returned
            bucket[1] += count
    buyers = await db.scalar(select(func.count(func.distinct(Payment.user_id))).where(
        *settled, Payment.amount > refunded))
    failed = await db.scalar(select(func.count(Payment.id)).where(
        Payment.payment_status == "FAILED", Payment.currency == "INR",
        Payment.created_at >= start, Payment.created_at <= now))
    active = await db.scalar(select(func.count(func.distinct(Subscription.user_id)))
        .join(Payment, Payment.subscription_id == Subscription.id)
        .where(current_pass(now), Subscription.plan_id != "FREE", Payment.user_id == Subscription.user_id,
               Payment.payment_status == "CAPTURED", Payment.amount > Payment.refunded_amount))
    return dict(
        gross_collected_rupees=gross / 100, total_refunds_rupees=refunds / 100,
        net_revenue_rupees=(gross - refunds) / 100, total_paying_customers=buyers,
        active_paid_subscriptions=active, captured_orders=captures, failed_orders=failed,
        payment_success_rate=round(100 * captures / (captures + failed), 2) if captures + failed else None,
        revenue_by_plan=[dict(plan=k, revenue_rupees=v[0] / 100, count=v[1])
                         for k, v in sorted(plans.items(), key=lambda item: (-item[1][0], item[0]))],
        daily_revenue_timeline=[dict(date=k, amount_rupees=v[0] / 100, payment_count=v[1])
                                for k, v in daily.items()],
    )
