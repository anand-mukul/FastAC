"""
FastAC — Phase 8 Analytics Event Collector
Asynchronously records validated client and server telemetry events respecting opt-out rules.
"""

import asyncio
from datetime import datetime
import time
from typing import Any, Dict, List, Optional
import weakref
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.logging import logger
from app.core.metrics import metrics
from app.db.base import utc_now, ensure_utc
from app.models.analytics import AnalyticsEvent, AnalyticsPreference
from app.services.analytics.event_schema import AnalyticsEventDTO
from app.services.analytics.event_validator import EventValidator

CRITICAL_BILLING_OR_SECURITY_EVENTS = frozenset({
    "subscription_started",
    "subscription_renewed",
    "subscription_cancelled",
    "payment_success",
    "payment_failed",
    "user_registered",
    "user_login_success",
    "user_login_failed",
})

_opt_out_local_cache: Dict[str, tuple[float, bool]] = {}
_OPT_OUT_TTL_SECONDS = 300


class TelemetryQueue:
    """
    Bounded per-worker async queue micro-batching non-critical server telemetry writes
    off the synchronous HTTP response path.
    """

    _queues: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Queue]" = weakref.WeakKeyDictionary()
    _workers: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Task]" = weakref.WeakKeyDictionary()
    _gauge_registered: bool = False

    @classmethod
    def _ensure_gauge(cls) -> None:
        if not cls._gauge_registered:
            metrics.register_gauge_callback(
                "fastac_telemetry_queue_depth",
                "Current queued background telemetry events across running loop",
                cls.current_depth,
            )
            cls._gauge_registered = True

    @classmethod
    def current_depth(cls) -> float:
        try:
            loop = asyncio.get_running_loop()
            q = cls._queues.get(loop)
            return float(q.qsize()) if q is not None else 0.0
        except RuntimeError:
            return float(sum(q.qsize() for q in list(cls._queues.values())))

    @classmethod
    def is_running(cls) -> bool:
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return False
        worker = cls._workers.get(loop)
        return worker is not None and not worker.done()

    @classmethod
    def start(cls) -> None:
        cls._ensure_gauge()
        loop = asyncio.get_running_loop()
        existing = cls._workers.get(loop)
        if existing is not None and not existing.done():
            return
        q: asyncio.Queue = asyncio.Queue(maxsize=settings.TELEMETRY_QUEUE_MAX_SIZE)
        cls._queues[loop] = q
        cls._workers[loop] = asyncio.create_task(cls._flush_loop(q))

    @classmethod
    async def _flush_loop(cls, queue: asyncio.Queue) -> None:
        while True:
            try:
                await asyncio.sleep(settings.TELEMETRY_FLUSH_INTERVAL_SECONDS)
                await cls.flush_once(queue=queue)
            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.warning("Background telemetry flusher error: %s", exc)

    @classmethod
    async def flush_once(
        cls,
        max_batch: int = 100,
        queue: Optional[asyncio.Queue] = None,
    ) -> int:
        if queue is None:
            try:
                queue = cls._queues.get(asyncio.get_running_loop())
            except RuntimeError:
                return 0
        if queue is None or queue.empty():
            return 0

        items: List[Dict[str, Any]] = []
        while len(items) < max_batch and not queue.empty():
            try:
                items.append(queue.get_nowait())
            except asyncio.QueueEmpty:
                break

        if not items:
            return 0

        from app.db.session import async_session_factory

        flushed = 0
        try:
            async with async_session_factory() as db:
                opt_out_map: Dict[str, bool] = {}
                user_ids = {
                    it.get("user_id")
                    for it in items
                    if it.get("user_id") and it.get("event_name") not in CRITICAL_BILLING_OR_SECURITY_EVENTS
                }
                for uid in user_ids:
                    opt_out_map[uid] = await EventCollector.is_user_opted_out(db, uid)

                records: List[AnalyticsEvent] = []
                for it in items:
                    uid = it.get("user_id")
                    if uid and it.get("event_name") not in CRITICAL_BILLING_OR_SECURITY_EVENTS and opt_out_map.get(uid):
                        continue
                    records.append(EventCollector._build_server_event_record(**it))

                if records:
                    db.add_all(records)
                    await db.commit()
                    flushed = len(records)
        except Exception as exc:
            logger.warning("Telemetry batch flush failed (%d events): %s", len(items), exc)
        finally:
            for _ in items:
                queue.task_done()
            metrics.set_gauge("fastac_telemetry_queue_depth", float(queue.qsize()))
        return flushed

    @classmethod
    async def stop_and_drain(cls, timeout: float = 5.0) -> int:
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return 0
        worker = cls._workers.pop(loop, None)
        queue = cls._queues.get(loop)
        if worker is not None and not worker.done():
            worker.cancel()
            try:
                await asyncio.wait_for(worker, timeout=1.0)
            except (asyncio.CancelledError, asyncio.TimeoutError):
                pass

        drained = 0
        deadline = time.perf_counter() + timeout
        while queue is not None and not queue.empty() and time.perf_counter() < deadline:
            count = await cls.flush_once(max_batch=100, queue=queue)
            drained += count
            if count == 0:
                break
        cls._queues.pop(loop, None)
        metrics.set_gauge("fastac_telemetry_queue_depth", 0.0)
        return drained

    @classmethod
    def enqueue(cls, payload: Dict[str, Any]) -> bool:
        try:
            loop = asyncio.get_running_loop()
            queue = cls._queues.get(loop)
            if queue is None:
                return False
            queue.put_nowait(payload)
            metrics.set_gauge("fastac_telemetry_queue_depth", float(queue.qsize()))
            return True
        except asyncio.QueueFull:
            metrics.inc_counter("fastac_telemetry_dropped_total")
            logger.warning("TelemetryQueue full; dropping non-critical event '%s'", payload.get("event_name"))
            return True  # Handled gracefully without blocking request path
        except RuntimeError:
            return False


class EventCollector:
    @classmethod
    async def is_user_opted_out(cls, db: AsyncSession, user_id: Optional[str]) -> bool:
        """Checks if the user has opted out of optional product analytics (cached when enabled)."""
        if not user_id:
            return False

        now = time.time()
        if settings.is_auth_cache_enabled:
            local = _opt_out_local_cache.get(user_id)
            if local and local[0] > now:
                return local[1]

            from app.services.upstash_service import UpstashRedisService
            if UpstashRedisService._is_redis_configured():
                cached = await UpstashRedisService.get_json(f"fa:analytics:opt_out:{user_id}")
                if isinstance(cached, bool):
                    _opt_out_local_cache[user_id] = (now + _OPT_OUT_TTL_SECONDS, cached)
                    return cached

        q = select(AnalyticsPreference.opt_out).where(AnalyticsPreference.user_id == user_id)
        res = await db.execute(q)
        opt_out = bool(res.scalar_one_or_none())
        if settings.is_auth_cache_enabled:
            _opt_out_local_cache[user_id] = (now + _OPT_OUT_TTL_SECONDS, opt_out)
            from app.services.upstash_service import UpstashRedisService
            if UpstashRedisService._is_redis_configured():
                await UpstashRedisService.set_json(f"fa:analytics:opt_out:{user_id}", opt_out, _OPT_OUT_TTL_SECONDS)
        return opt_out

    @classmethod
    async def invalidate_opt_out_cache(cls, user_id: str) -> None:
        _opt_out_local_cache.pop(user_id, None)
        from app.services.upstash_service import UpstashRedisService
        if UpstashRedisService._is_redis_configured():
            await UpstashRedisService.delete_key(f"fa:analytics:opt_out:{user_id}")

    @classmethod
    async def record_client_events(
        cls,
        db: AsyncSession,
        user_id: Optional[str],
        events: List[AnalyticsEventDTO],
    ) -> int:
        """
        Validates, filters, and records a batch of client telemetry events.
        Respects user opt-out preferences. Returns the count of ingested events.
        """
        if not events:
            return 0

        # Check opt-out
        if user_id and await cls.is_user_opted_out(db, user_id):
            logger.debug(f"User '{user_id}' has opted out of analytics. Discarding {len(events)} events.")
            return 0

        records_to_add = []
        now = utc_now()

        for ev in events:
            is_valid, reason = EventValidator.validate_client_event(ev)
            if not is_valid:
                logger.warning(f"Rejected invalid analytics event: {reason}")
                continue

            record = AnalyticsEvent(
                event_name=ev.event_name,
                user_id=user_id,
                session_id=ev.session_id,
                feature_name=ev.feature_name,
                duration_ms=ev.duration_ms,
                success=ev.success,
                failure_category=ev.failure_category,
                token_usage=ev.token_usage,
                model_identifier=ev.model_identifier,
                plan_identifier=ev.plan_identifier,
                application_version=ev.application_version,
                request_id=ev.request_id,
                created_at=ensure_utc(ev.timestamp) or now,
            )
            records_to_add.append(record)

        if records_to_add:
            db.add_all(records_to_add)
            await db.commit()

        return len(records_to_add)

    @classmethod
    def _build_server_event_record(
        cls,
        event_name: str,
        user_id: Optional[str] = None,
        feature_name: Optional[str] = None,
        duration_ms: Optional[int] = None,
        success: bool = True,
        failure_category: Optional[str] = None,
        token_usage: Optional[int] = None,
        model_identifier: Optional[str] = None,
        plan_identifier: Optional[str] = None,
        request_id: Optional[str] = None,
        provider: Optional[str] = None,
        prompt_tokens: Optional[int] = None,
        completion_tokens: Optional[int] = None,
        cost_usd: Optional[float] = None,
        error_type: Optional[str] = None,
        error_message: Optional[str] = None,
        cascade_trail_json: Optional[str] = None,
        created_at: Optional[datetime] = None,
    ) -> AnalyticsEvent:
        return AnalyticsEvent(
            event_name=event_name,
            user_id=user_id,
            feature_name=feature_name,
            duration_ms=duration_ms,
            success=success,
            failure_category=failure_category,
            token_usage=token_usage,
            model_identifier=model_identifier,
            plan_identifier=plan_identifier,
            request_id=request_id,
            provider=provider,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            cost_usd=cost_usd,
            error_type=error_type,
            error_message=error_message,
            cascade_trail_json=cascade_trail_json,
            created_at=created_at or utc_now(),
        )

    @classmethod
    async def enqueue_or_record_server_event(
        cls,
        db: Optional[AsyncSession],
        event_name: str,
        **kwargs: Any,
    ) -> Optional[AnalyticsEvent]:
        """
        Enqueues non-critical server telemetry in O(1) when TelemetryQueue is active,
        falling back to transactional recording for critical billing/security events
        or when background workers are not running (e.g. isolated unit tests).
        """
        if event_name not in CRITICAL_BILLING_OR_SECURITY_EVENTS and TelemetryQueue.is_running():
            payload = {"event_name": event_name, "created_at": utc_now(), **kwargs}
            if TelemetryQueue.enqueue(payload):
                return None

        if db is None:
            return None
        return await cls.record_server_event(db=db, event_name=event_name, **kwargs)

    @classmethod
    async def record_server_event(
        cls,
        db: AsyncSession,
        event_name: str,
        user_id: Optional[str] = None,
        feature_name: Optional[str] = None,
        duration_ms: Optional[int] = None,
        success: bool = True,
        failure_category: Optional[str] = None,
        token_usage: Optional[int] = None,
        model_identifier: Optional[str] = None,
        plan_identifier: Optional[str] = None,
        request_id: Optional[str] = None,
        provider: Optional[str] = None,
        prompt_tokens: Optional[int] = None,
        completion_tokens: Optional[int] = None,
        cost_usd: Optional[float] = None,
        error_type: Optional[str] = None,
        error_message: Optional[str] = None,
        cascade_trail_json: Optional[str] = None,
    ) -> Optional[AnalyticsEvent]:
        """
        Direct server-side event recording (trusted source).
        Respects opt-out for general telemetry; non-critical events are skipped if user opted out.
        """
        if event_name not in CRITICAL_BILLING_OR_SECURITY_EVENTS and user_id:
            if await cls.is_user_opted_out(db, user_id):
                return None

        record = cls._build_server_event_record(
            event_name=event_name,
            user_id=user_id,
            feature_name=feature_name,
            duration_ms=duration_ms,
            success=success,
            failure_category=failure_category,
            token_usage=token_usage,
            model_identifier=model_identifier,
            plan_identifier=plan_identifier,
            request_id=request_id,
            provider=provider,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            cost_usd=cost_usd,
            error_type=error_type,
            error_message=error_message,
            cascade_trail_json=cascade_trail_json,
        )
        db.add(record)
        await db.commit()
        return record

