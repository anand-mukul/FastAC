"""
FastAC — Phase 8 Analytics Query Engine
Provides aggregated, performant analytics queries for the internal admin dashboard.
"""

from math import ceil
from typing import Any, Dict, List
from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.base import utc_now, ensure_utc
from app.services.access import day
from app.services.analytics.admin_reporting import current_pass, period_start
from app.models.analytics import AnalyticsEvent
from app.models.project import Project, ProjectPatch
from app.models.subscription import Subscription
from app.models.enums import SubscriptionStatus
from app.models.user import User
from app.services.pricing_registry import ModelPricingRegistry


# Intermediate provider attempts are useful diagnostics, not additional customer calls.
TERMINAL_AI = AnalyticsEvent.event_name.in_([
    "code_generated", "code_optimized", "code_debugged", "code_repaired", "code_analyzed",
    "code_explained", "ai_request_completed", "ai_request_failed",
])
FAILED_AI = (AnalyticsEvent.success.is_(False) | (AnalyticsEvent.event_name == "ai_request_failed"))


def nearest_rank(values, fraction):
    return values[max(0, ceil(len(values) * fraction) - 1)] if values else 0


class AnalyticsQueries:

    @classmethod
    async def get_overview(cls, db: AsyncSession) -> Dict[str, Any]:
        """Provides high-level SaaS health overview."""
        now = utc_now()
        activity = await db.execute(select(*[
            func.count(func.distinct(case((AnalyticsEvent.created_at >= period_start(n, now), User.id))))
            for n in (1, 7, 30)
        ]).join_from(AnalyticsEvent, User, AnalyticsEvent.user_id == User.id)
          .where(User.role == "USER", AnalyticsEvent.created_at >= period_start(30, now),
                 AnalyticsEvent.created_at <= now))
        dau, wau, mau = activity.one()
        # Count each customer once, including accounts with no subscription row yet.
        latest = select(Subscription.user_id, Subscription.plan_id,
            func.row_number().over(partition_by=Subscription.user_id,
                order_by=(Subscription.created_at.desc(), Subscription.id)).label("rank")
        ).where(current_pass(now)).subquery()
        counts = dict((await db.execute(select(latest.c.plan_id, func.count(User.id))
            .select_from(User).outerjoin(latest, (latest.c.user_id == User.id) & (latest.c.rank == 1))
            .where(User.role == "USER").group_by(latest.c.plan_id))).all())
        total_users = sum(counts.values())
        pro_count = counts.get("PLAN_CORE_PASS", 0)
        prem_count = counts.get("PLAN_AUTOPILOT_PASS", 0)

        return {
            "total_users": total_users,
            "active_users_daily": dau,
            "active_users_weekly": wau,
            "active_users_monthly": mau,
            "free_users": counts.get(None, 0) + counts.get("FREE", 0),
            "pro_users": pro_count,
            "premium_users": prem_count,
        }

    @classmethod
    async def get_feature_adoption(cls, db: AsyncSession, days: int = 30) -> List[Dict[str, Any]]:
        """Returns adoption and usage breakdown per feature."""
        cutoff = period_start(days)
        q = (
            select(
                AnalyticsEvent.feature_name,
                func.count(AnalyticsEvent.id).label("usage_count"),
                func.count(func.distinct(AnalyticsEvent.user_id)).label("unique_users"),
                func.avg(AnalyticsEvent.duration_ms).label("avg_latency_ms"),
            )
            .where(AnalyticsEvent.created_at >= cutoff, AnalyticsEvent.feature_name.isnot(None))
            .group_by(AnalyticsEvent.feature_name)
            .order_by(func.count(AnalyticsEvent.id).desc())
        )
        res = await db.execute(q)
        return [
            {
                "feature_name": row.feature_name,
                "usage_count": row.usage_count,
                "unique_users": row.unique_users,
                "avg_latency_ms": round(float(row.avg_latency_ms or 0), 1),
            }
            for row in res.all()
        ]

    @classmethod
    async def get_ai_performance(cls, db: AsyncSession, days: int = 7) -> Dict[str, Any]:
        """Calculates AI latency percentiles, error categories, and model distributions."""
        cutoff = period_start(days)

        # Failure categories
        failures_q = (
            select(
                AnalyticsEvent.failure_category,
                func.count(AnalyticsEvent.id).label("count"),
            )
            .where(AnalyticsEvent.created_at >= cutoff, TERMINAL_AI, FAILED_AI)
            .group_by(AnalyticsEvent.failure_category)
        )
        failures_res = await db.execute(failures_q)
        failure_breakdown = {row.failure_category or "UNKNOWN": row.count for row in failures_res.all()}

        # Model distribution
        models_q = (
            select(
                AnalyticsEvent.model_identifier,
                func.count(AnalyticsEvent.id).label("count"),
                func.coalesce(func.sum(AnalyticsEvent.token_usage), 0).label("tokens"),
            )
            .where(AnalyticsEvent.created_at >= cutoff, TERMINAL_AI, AnalyticsEvent.model_identifier.isnot(None))
            .group_by(AnalyticsEvent.model_identifier)
        )
        models_res = await db.execute(models_q)
        model_distribution = [
            {"model": row.model_identifier, "requests": row.count, "tokens": row.tokens}
            for row in models_res.all()
        ]

        # Latency statistics
        durations_q = (
            select(AnalyticsEvent.duration_ms)
            .where(AnalyticsEvent.created_at >= cutoff, TERMINAL_AI, AnalyticsEvent.duration_ms.isnot(None))
            .order_by(AnalyticsEvent.duration_ms.asc())
        )
        durations = (await db.execute(durations_q)).scalars().all()

        p50 = 0
        p95 = 0
        avg_lat = 0
        if durations:
            n = len(durations)
            avg_lat = round(sum(durations) / n, 1)
            p50 = nearest_rank(durations, 0.50)
            p95 = nearest_rank(durations, 0.95)

        return {
            "total_measured_requests": len(durations),
            "average_latency_ms": avg_lat,
            "p50_latency_ms": p50,
            "p95_latency_ms": p95,
            "failure_categories": failure_breakdown,
            "model_distribution": model_distribution,
        }

    @classmethod
    async def get_ai_errors_and_failures(
        cls, db: AsyncSession, days: int = 7, limit: int = 50
    ) -> Dict[str, Any]:
        """
        Calculates granular failure statistics, model error distributions,
        fallback activation & recovery rates, and returns the recent incident feed.
        """
        cutoff = period_start(days)

        # 1. Total AI events in period
        total_q = select(func.count(AnalyticsEvent.id)).where(
            AnalyticsEvent.created_at >= cutoff,
            TERMINAL_AI,
        )
        total_calls = (await db.execute(total_q)).scalar_one() or 0

        # 2. Failed calls
        failed_q = select(func.count(AnalyticsEvent.id)).where(
            AnalyticsEvent.created_at >= cutoff,
            TERMINAL_AI, FAILED_AI,
        )
        failed_calls = (await db.execute(failed_q)).scalar_one() or 0

        error_rate = round((failed_calls / total_calls * 100), 2) if total_calls > 0 else 0.0

        # 3. Failures by model
        failures_model_q = (
            select(
                AnalyticsEvent.model_identifier,
                func.count(AnalyticsEvent.id).label("count"),
            )
            .where(
                AnalyticsEvent.created_at >= cutoff,
                (TERMINAL_AI & FAILED_AI) | (AnalyticsEvent.event_name == "ai_model_failure"),
                AnalyticsEvent.model_identifier.isnot(None),
            )
            .group_by(AnalyticsEvent.model_identifier)
            .order_by(func.count(AnalyticsEvent.id).desc())
        )
        failures_model_res = await db.execute(failures_model_q)
        failures_by_model = {row.model_identifier: row.count for row in failures_model_res.all()}

        # 4. Failures by category
        failures_cat_q = (
            select(
                AnalyticsEvent.failure_category,
                func.count(AnalyticsEvent.id).label("count"),
            )
            .where(
                AnalyticsEvent.created_at >= cutoff,
                TERMINAL_AI, FAILED_AI, AnalyticsEvent.failure_category.isnot(None),
            )
            .group_by(AnalyticsEvent.failure_category)
            .order_by(func.count(AnalyticsEvent.id).desc())
        )
        failures_cat_res = await db.execute(failures_cat_q)
        failures_by_category = {row.failure_category: row.count for row in failures_cat_res.all()}

        # 5. Fallback stats
        fb_total_q = select(func.count(AnalyticsEvent.id)).where(
            AnalyticsEvent.created_at >= cutoff,
            AnalyticsEvent.event_name == "ai_fallback_triggered",
        )
        total_fallbacks = (await db.execute(fb_total_q)).scalar_one() or 0

        fb_rec_q = select(func.count(AnalyticsEvent.id)).where(
            AnalyticsEvent.created_at >= cutoff,
            AnalyticsEvent.event_name == "ai_fallback_triggered",
            AnalyticsEvent.success == True,
        )
        recovered_fallbacks = (await db.execute(fb_rec_q)).scalar_one() or 0

        fallback_recovery_rate = (
            round((recovered_fallbacks / total_fallbacks * 100), 2)
            if total_fallbacks > 0
            else None
        )

        primary_successes = max(0, total_calls - failed_calls - recovered_fallbacks)
        primary_failures = total_calls - primary_successes

        # 6. Latency percentiles (P50, P90, P95, P99)
        durations_q = (
            select(AnalyticsEvent.duration_ms)
            .where(AnalyticsEvent.created_at >= cutoff, TERMINAL_AI, AnalyticsEvent.duration_ms.isnot(None))
            .order_by(AnalyticsEvent.duration_ms.asc())
        )
        durations = (await db.execute(durations_q)).scalars().all()
        p50 = 0
        p90 = 0
        p95 = 0
        p99 = 0
        if durations:
            n = len(durations)
            p50 = nearest_rank(durations, 0.50)
            p90 = nearest_rank(durations, 0.90)
            p95 = nearest_rank(durations, 0.95)
            p99 = nearest_rank(durations, 0.99)

        # Availability SLI against target 99.5%
        availability_sli = round((1.0 - (failed_calls / total_calls)) * 100.0, 2) if total_calls > 0 else None
        target_slo = 99.5
        error_budget_total = total_calls * 0.005
        error_budget_consumed = round((failed_calls / error_budget_total) * 100.0, 1) if total_calls > 0 else 0.0
        slo_status = "unmeasured" if not total_calls else "healthy" if error_budget_consumed < 60 else ("warning" if error_budget_consumed <= 100 else "breached")

        # 7. Recent incident feed with full OpenTelemetry cascade trails
        incidents_q = (
            select(AnalyticsEvent)
            .where(
                AnalyticsEvent.created_at >= cutoff,
                (TERMINAL_AI & FAILED_AI) | (AnalyticsEvent.event_name.in_(["ai_model_failure", "ai_fallback_triggered"])),
            )
            .order_by(AnalyticsEvent.created_at.desc())
            .limit(limit)
        )
        incidents_res = await db.execute(incidents_q)
        incidents = incidents_res.scalars().all()

        import json
        incident_list = []
        for ev in incidents:
            parsed_trail = []
            if ev.cascade_trail_json:
                try:
                    parsed_trail = json.loads(ev.cascade_trail_json)
                except Exception:
                    parsed_trail = []

            incident_list.append({
                "id": ev.id,
                "timestamp": ensure_utc(ev.created_at).isoformat(),
                "event_name": ev.event_name,
                "feature_name": ev.feature_name or "ai_task",
                "model_identifier": ev.model_identifier or "unknown",
                "provider": ev.provider or "unknown",
                "failure_category": ev.failure_category or ("NONE" if ev.success else "UNKNOWN"),
                "error_type": ev.error_type or ("unknown_error" if not ev.success else None),
                "error_message": ev.error_message or "",
                "duration_ms": ev.duration_ms,
                "cost_usd": ev.cost_usd,
                "success": ev.success,
                "request_id": ev.request_id,
                "user_id": (ev.user_id[:8] + "...") if ev.user_id else "Anonymous",
                "cascade_trail": parsed_trail,
            })

        return {
            "total_ai_calls": total_calls,
            "failed_calls": failed_calls,
            "error_rate_percent": error_rate,
            "slo": {
                "target_slo_percent": target_slo,
                "availability_sli_percent": availability_sli,
                "error_budget_consumed_percent": error_budget_consumed,
                "status": slo_status,
            },
            "latencies": {
                "p50_latency_ms": p50,
                "p90_latency_ms": p90,
                "p95_latency_ms": p95,
                "p99_latency_ms": p99,
            },
            "cascade_funnel": {
                "total_requests": total_calls,
                "primary_successes": primary_successes,
                "primary_failures": primary_failures,
                "fallback_attempts": total_fallbacks,
                "fallback_recovered": recovered_fallbacks,
                "terminal_failures": failed_calls,
                "recovery_rate_percent": fallback_recovery_rate,
            },
            "p50_latency_ms": p50,
            "p95_latency_ms": p95,
            "failures_by_model": failures_by_model,
            "failures_by_category": failures_by_category,
            "total_fallbacks": total_fallbacks,
            "recovered_fallbacks": recovered_fallbacks,
            "fallback_recovery_rate_percent": fallback_recovery_rate,
            "recent_incidents": incident_list,
        }

    @classmethod
    async def get_project_intelligence_metrics(cls, db: AsyncSession) -> Dict[str, Any]:
        """Measures project indexing volume and patch outcomes."""
        total_projects = (await db.execute(select(func.count(Project.id)))).scalar_one() or 0
        total_patches = (await db.execute(select(func.count(ProjectPatch.id)))).scalar_one() or 0
        applied_patches = (await db.execute(select(func.count(ProjectPatch.id)).where(ProjectPatch.status == "applied"))).scalar_one() or 0
        rolled_back = (await db.execute(select(func.count(ProjectPatch.id)).where(ProjectPatch.status == "rolled_back"))).scalar_one() or 0

        return {
            "total_imported_projects": total_projects,
            "total_patches_generated": total_patches,
            "applied_patches": applied_patches,
            "rolled_back_patches": rolled_back,
            "application_success_rate": round((applied_patches / total_patches * 100), 2) if total_patches > 0 else None,
        }

    @classmethod
    async def get_detailed_cost_report(cls, db: AsyncSession, days: int = 30) -> Dict[str, Any]:
        """
        Calculates official cost breakdowns per feature, provider, and model,
        and derives unit costs per 1k requests and per task.
        """
        cutoff = period_start(days)
        events_q = select(AnalyticsEvent).where(
            AnalyticsEvent.created_at >= cutoff,
            TERMINAL_AI, (AnalyticsEvent.token_usage.isnot(None) | AnalyticsEvent.cost_usd.isnot(None)),
        )
        events_res = await db.execute(events_q)
        events = events_res.scalars().all()

        total_cost_usd = 0.0
        feature_costs: Dict[str, float] = {}
        provider_costs: Dict[str, float] = {}
        model_costs: Dict[str, float] = {}
        daily_costs: Dict[str, float] = {}
        total_requests = len(events)
        successful_requests = 0
        failed_requests = 0

        for ev in events:
            m = ev.model_identifier or "deepseek-flash"
            if ev.provider:
                p = ev.provider.lower().strip()
            elif "deepseek" in m.lower():
                p = "deepseek"
            elif "gemini" in m.lower():
                p = "gemini"
            elif "gpt" in m.lower() or m.lower().startswith("o3"):
                p = "openai"
            elif "deepseek" in m.lower():
                p = "deepseek"
            elif "gpt" in m.lower():
                p = "openai"
            elif "claude" in m.lower():
                p = "anthropic"
            else:
                p = "deepseek"

            tok = ev.token_usage or 0
            p_tok = ev.prompt_tokens if ev.prompt_tokens is not None else int(tok * 0.6)
            c_tok = ev.completion_tokens if ev.completion_tokens is not None else max(0, tok - p_tok)
            cost = ev.cost_usd if ev.cost_usd is not None else ModelPricingRegistry.calculate_cost(p, m, p_tok, c_tok)["total_cost_usd"]

            total_cost_usd += cost
            feature = ev.feature_name or "other"
            feature_costs[feature] = feature_costs.get(feature, 0.0) + cost
            provider_costs[p] = provider_costs.get(p, 0.0) + cost
            model_costs[m] = model_costs.get(m, 0.0) + cost
            day_key = day(ensure_utc(ev.created_at))
            daily_costs[day_key] = daily_costs.get(day_key, 0.0) + cost

            if ev.success is False:
                failed_requests += 1
            else:
                successful_requests += 1

        total_tokens = sum(ev.token_usage or 0 for ev in events)
        cost_per_1k = round((total_cost_usd / total_requests * 1000.0), 4) if total_requests > 0 else 0.0
        daily_timeline = [
            {"date": day, "cost_usd": usd_val, "cost_inr": round(usd_val * 87.0, 6)}
            for day, usd_val in sorted(daily_costs.items())
        ]

        return {
            "period_days": days,
            "total_measured_requests": total_requests,
            "successful_requests": successful_requests,
            "failed_requests": failed_requests,
            "total_tokens": total_tokens,
            "total_cost_usd": round(total_cost_usd, 8),
            "total_cost_inr": round(total_cost_usd * 87.0, 6),
            "cost_per_1000_requests_usd": cost_per_1k,
            "cost_per_feature": feature_costs,
            "cost_per_provider": provider_costs,
            "cost_per_model": model_costs,
            "by_model": [{"model": k, "cost_usd": v, "cost_inr": round(v * 87.0, 6)} for k, v in model_costs.items()],
            "by_feature": [{"feature": k, "cost_usd": v, "cost_inr": round(v * 87.0, 6)} for k, v in feature_costs.items()],
            "daily_timeline": daily_timeline,
            "calculation_basis": "OFFICIAL_CATALOG_RATES",
        }
