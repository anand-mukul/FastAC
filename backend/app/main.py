"""
FastAC — Hardened FastAPI Main Application Entry Point
Equipped with Idempotency Support, Adaptive Backoff Compliance, and Telemetry Tracing.
"""

import asyncio
import base64
import time
import uuid
from contextlib import asynccontextmanager
from typing import Dict, Tuple
from fastapi import FastAPI, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.config import settings
from app.core.logging import get_logger, setup_logging, set_request_id, format_exception_detail
from app.api.router import api_router
from app.db.session import init_db, close_db

logger = get_logger("fastac.server")


async def _periodic_analytics_rollup():
    """Background task running periodic aggregation and retention pruning."""
    from datetime import datetime, timezone
    from app.services.analytics.event_aggregator import EventAggregator
    from app.services.analytics.analytics_retention import AnalyticsRetentionService
    from app.services.platform_settings import record_job_run
    from app.db.session import async_session_factory

    while True:
        try:
            await asyncio.sleep(86400)  # Every 24 hours
            t0 = time.perf_counter()
            async with async_session_factory() as session:
                today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
                agg_count = await EventAggregator.aggregate_daily_metrics(session, today)
                purged_count = await AnalyticsRetentionService.purge_expired_events(session)
            elapsed_ms = (time.perf_counter() - t0) * 1000.0
            await record_job_run(
                "job_analytics_daily_rollup",
                elapsed_ms,
                "COMPLETED",
                {"metrics_aggregated": agg_count, "expired_events_purged": purged_count},
            )
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.warning("Background analytics rollup task warning: %s", format_exception_detail(e))
            await asyncio.sleep(300)


async def _init_active_ai_provider():
    """Restores admin-configured AI provider from database on startup."""
    import json
    from sqlalchemy import select
    from app.db.session import async_session_factory
    from app.models.feature_flag import FeatureFlag
    from app.ai.provider_manager import ProviderManager
    from app.services.platform_settings import publish_active_ai_provider

    try:
        async with async_session_factory() as session:
            q = select(FeatureFlag).where(FeatureFlag.key == "active_ai_provider", FeatureFlag.is_enabled == True)
            res = await session.execute(q)
            flag = res.scalar_one_or_none()
            if flag and flag.description:
                data = json.loads(flag.description)
                prov = data.get("provider")
                mod = data.get("model")
                if prov:
                    ProviderManager.set_default_provider_name(
                        prov,
                        mod,
                        clear_override=(settings.ENVIRONMENT != "test"),
                    )
                    await publish_active_ai_provider(prov, mod)
    except Exception as e:
        logger.warning("Could not restore active AI provider from database: %s", format_exception_detail(e))


@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Application lifespan manager.
    Initializes database schema and default subscription tiers on startup,
    restores configured default AI provider, schedules background rollups,
    and gracefully drains database connection pools on shutdown.
    """
    setup_logging(settings.LOG_LEVEL, settings.LOG_FORMAT)
    logger.info(
        "FastAC server initializing (environment=%s, log_level=%s, log_format=%s)",
        settings.ENVIRONMENT,
        settings.LOG_LEVEL,
        settings.LOG_FORMAT,
    )
    await init_db()
    await _init_active_ai_provider()

    # Ephemeral Working Memory (Upstash Redis) initialization check
    try:
        from app.services.upstash_service import UpstashRedisService
        redis_status = await UpstashRedisService.check_connection()
        if redis_status.get("available"):
            logger.info(
                "Upstash Redis verified (protocol=%s, latency=%.2fms)",
                redis_status.get("protocol"),
                redis_status.get("latency_ms", 0.0),
            )
        else:
            reason = redis_status.get("message") or redis_status.get("error") or "unreachable"
            logger.warning("Upstash Redis status: %s — utilizing local memory fallback", reason)
    except Exception as exc:
        logger.warning("Upstash Redis probe failed on startup: %s", format_exception_detail(exc))

    rollup_task = asyncio.create_task(_periodic_analytics_rollup())
    try:
        yield
    finally:
        logger.info("FastAC server graceful shutdown initiated")
        rollup_task.cancel()
        try:
            await asyncio.wait_for(rollup_task, timeout=2.0)
        except (asyncio.CancelledError, asyncio.TimeoutError):
            pass
        await close_db()


app = FastAPI(
    title=settings.SERVICE_NAME,
    version=settings.SERVICE_VERSION,
    description="Intelligent coding practice assistant backend powering FastAC Chrome Extension.",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# Idempotency cache: key -> (timestamp, status_code, body_bytes, headers_dict)
_idempotency_cache: Dict[str, Tuple[float, int, bytes, Dict[str, str]]] = {}

# Configure CORS Middleware
# Allows localhost dev servers and Chrome Extension origins (chrome-extension://*)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=r"^chrome-extension://[a-z0-9]+$",
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=[
        "X-Request-ID",
        "Content-Length",
        "Retry-After",
        "Idempotency-Key",
        "X-Idempotent-Replay",
        "X-FastAC-Provider",
        "X-FastAC-Model",
        "X-FastAC-Fallback-Used",
        "X-FastAC-Latency",
        "X-FastAC-Error-Category",
    ],
)


@app.middleware("http")
async def security_and_tracing_middleware(request: Request, call_next):
    """
    1. Injects or forwards unique correlation ID (X-Request-ID).
    2. Enforces Idempotency-Key deduplication for safe retry pipelines.
    3. Logs incoming operations with timing and client metadata.
    4. Injects defensive HTTP security headers.
    """
    request_id = request.headers.get("x-request-id") or str(uuid.uuid4())
    request.state.request_id = request_id
    set_request_id(request_id)
    idempotency_key = request.headers.get("idempotency-key")

    from app.services.platform_settings import get_platform_settings, sync_active_ai_provider_from_cache
    from app.services.upstash_service import UpstashRedisService

    await sync_active_ai_provider_from_cache()

    start_time = time.time()
    path = request.url.path
    method = request.method

    # Enforce global maintenance mode across non-admin, non-health endpoints
    _maint_bypass = (
        path == "/"
        or path.startswith("/docs")
        or path.startswith("/redoc")
        or path.startswith("/openapi.json")
        or path.startswith("/api/health")
        or path.startswith("/api/ready")
        or path.startswith("/api/auth/login")
        or path.startswith("/api/auth/refresh")
        or path.startswith("/api/auth/logout")
        or path.startswith("/api/auth/me")
        or path.startswith("/api/admin")
    )
    if not _maint_bypass:
        plat_cfg = await get_platform_settings()
        if plat_cfg.get("maintenance_mode"):
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                headers={"X-Request-ID": request_id, "Retry-After": "300"},
                content={
                    "success": False,
                    "error_code": "MAINTENANCE_MODE",
                    "detail": plat_cfg.get("announcement_banner") or "FastAC is undergoing scheduled maintenance.",
                    "request_id": request_id,
                    "timestamp": time.time(),
                },
            )

    # Check idempotency cache for duplicate POST requests (Redis when configured, local fallback otherwise)
    if idempotency_key and method == "POST":
        cached_body: bytes | None = None
        cached_status = 200
        cached_headers: Dict[str, str] = {}

        if UpstashRedisService._is_redis_configured():
            remote_idem = await UpstashRedisService.get_json(f"fa:idem:{idempotency_key}")
            if isinstance(remote_idem, dict) and "body_b64" in remote_idem:
                cached_body = base64.b64decode(remote_idem["body_b64"])
                cached_status = int(remote_idem.get("status_code", 200))
                cached_headers = dict(remote_idem.get("headers", {}))

        if cached_body is None:
            cached = _idempotency_cache.get(idempotency_key)
            if cached and (time.time() - cached[0]) < 15.0:
                _, cached_status, cached_body, cached_headers = cached

        if cached_body is not None:
            logger.info("Idempotent request cache hit (key=%s)", idempotency_key)
            resp_headers = dict(cached_headers)
            resp_headers["X-Request-ID"] = request_id
            resp_headers["X-Idempotent-Replay"] = "true"
            return Response(
                content=cached_body,
                status_code=cached_status,
                headers=resp_headers,
                media_type="application/json",
            )

    try:
        response = await call_next(request)
        duration_ms = round((time.time() - start_time) * 1000, 2)
        logger.info("HTTP %s %s -> %d (%.2fms)", method, path, response.status_code, duration_ms)

        # Inject standard security headers
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["X-XSS-Protection"] = "1; mode=block"

        if settings.ENVIRONMENT == "production":
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"

        # Cache successful idempotent responses and prune stale entries
        if idempotency_key and method == "POST" and response.status_code < 400:
            now_ts = time.time()
            if len(_idempotency_cache) > 500:
                stale_keys = [k for k, v in _idempotency_cache.items() if (now_ts - v[0]) > 30.0]
                for k in stale_keys:
                    _idempotency_cache.pop(k, None)

            body_chunks = [chunk async for chunk in response.body_iterator]
            full_body = b"".join(body_chunks)
            headers_dict = dict(response.headers)
            _idempotency_cache[idempotency_key] = (
                now_ts,
                response.status_code,
                full_body,
                headers_dict,
            )
            if UpstashRedisService._is_redis_configured():
                await UpstashRedisService.set_json(
                    f"fa:idem:{idempotency_key}",
                    {
                        "status_code": response.status_code,
                        "body_b64": base64.b64encode(full_body).decode("ascii"),
                        "headers": headers_dict,
                    },
                    ttl_seconds=15,
                )
            return Response(
                content=full_body,
                status_code=response.status_code,
                headers=headers_dict,
                media_type=response.media_type,
            )

        return response
    except Exception as exc:
        duration_ms = round((time.time() - start_time) * 1000, 2)
        logger.error(
            "HTTP %s %s -> Unhandled Exception after %.2fms: %s",
            method,
            path,
            duration_ms,
            format_exception_detail(exc),
        )
        raise exc
    finally:
        set_request_id(None)


@app.exception_handler(StarletteHTTPException)
async def custom_http_exception_handler(request: Request, exc: StarletteHTTPException):
    """
    Returns uniform JSON error format for standard HTTP exceptions with request tracking.
    Injects Retry-After header for rate-limit protection.
    """
    code_map = {
        400: "BAD_REQUEST",
        401: "UNAUTHORIZED",
        403: "FORBIDDEN",
        404: "NOT_FOUND",
        413: "PAYLOAD_TOO_LARGE",
        429: "RATE_LIMITED",
        500: "INTERNAL_SERVER_ERROR",
        503: "SERVICE_UNAVAILABLE",
        504: "GATEWAY_TIMEOUT",
    }
    error_code = code_map.get(exc.status_code, f"HTTP_{exc.status_code}")
    request_id = getattr(request.state, "request_id", "unknown")

    headers = {"X-Request-ID": request_id}
    if exc.status_code == 429:
        headers["Retry-After"] = "5"

    return JSONResponse(
        status_code=exc.status_code,
        headers=headers,
        content={
            "success": False,
            "error_code": error_code,
            "detail": exc.detail,
            "request_id": request_id,
            "retry_after": 5 if exc.status_code == 429 else None,
            "timestamp": time.time(),
        },
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    """
    Provides clear, readable field validation error messages without leaking stack traces.
    """
    errors = exc.errors()
    first_error = errors[0] if errors else {}
    field_loc = " -> ".join(str(loc) for loc in first_error.get("loc", []))
    msg = first_error.get("msg", "Invalid field format")

    detail = f"Validation failed at '{field_loc}': {msg}"
    request_id = getattr(request.state, "request_id", "unknown")

    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        headers={"X-Request-ID": request_id},
        content={
            "success": False,
            "error_code": "VALIDATION_ERROR",
            "detail": detail,
            "request_id": request_id,
            "timestamp": time.time(),
        },
    )


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    """
    Catches any unhandled server errors, logs securely, and returns safe 500 response.
    """
    request_id = getattr(request.state, "request_id", "unknown")
    logger.error("Global unhandled exception on %s %s: %s", request.method, request.url.path, format_exception_detail(exc), exc_info=True)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        headers={"X-Request-ID": request_id},
        content={
            "success": False,
            "error_code": "INTERNAL_SERVER_ERROR",
            "detail": "An unexpected server error occurred while processing the request.",
            "request_id": request_id,
            "timestamp": time.time(),
        },
    )


# Mount versioned API routes
app.include_router(api_router)


@app.get("/", tags=["Root"])
async def root():
    return {
        "service": settings.SERVICE_NAME,
        "version": settings.SERVICE_VERSION,
        "environment": settings.ENVIRONMENT,
        "status": "operational",
        "api_docs": "/docs",
        "health_check": "/api/health",
        "readiness_check": "/api/ready",
    }
