"""
FastAC — Hardened FastAPI Main Application Entry Point
Equipped with Idempotency Support, Adaptive Backoff Compliance, and Telemetry Tracing.
"""

import asyncio
import base64
import hashlib
import hmac
import time
import uuid
from contextlib import asynccontextmanager
from typing import Dict, Tuple
from fastapi import Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, PlainTextResponse
from fastapi.exceptions import RequestValidationError
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.config import settings
from app.core.logging import get_logger, setup_logging, set_request_id, format_exception_detail
from app.core.metrics import metrics
from app.api.router import api_router
from app.db.session import init_db, close_db, get_db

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
            from app.services.upstash_service import UpstashRedisService
            worker_lock_id = uuid.uuid4().hex[:12]
            if not await UpstashRedisService.try_acquire_lock("fa:lock:analytics_rollup", worker_lock_id, ttl_seconds=82800):
                logger.debug("Skipping analytics rollup on worker %s (lock held by peer)", worker_lock_id)
                continue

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

    # Warm shared platform settings and OTA config caches on startup.
    try:
        from app.db.session import async_session_factory
        from app.services.platform_settings import seed_platform_settings_cache
        from app.api.routes.extension_config import seed_ota_cache
        async with async_session_factory() as session:
            await seed_platform_settings_cache(session)
            await seed_ota_cache(session)
    except Exception as exc:
        logger.warning("Platform settings cache warmup warning: %s", format_exception_detail(exc))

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

    from app.services.analytics.event_collector import TelemetryQueue
    from app.services.upstash_service import UpstashRedisService
    from app.ai.provider import close_ai_http_clients

    TelemetryQueue.start()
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
        try:
            await TelemetryQueue.stop_and_drain(timeout=5.0)
        except Exception:
            pass
        try:
            await close_ai_http_clients()
        except Exception:
            pass
        try:
            await UpstashRedisService.close()
        except Exception:
            pass
        await close_db()


_is_prod_runtime = (settings.ENVIRONMENT or "").lower().strip() == "production"

app = FastAPI(
    title=settings.SERVICE_NAME,
    version=settings.SERVICE_VERSION,
    description="Intelligent coding practice assistant backend powering FastAC Chrome Extension.",
    docs_url=None if _is_prod_runtime else "/docs",
    redoc_url=None if _is_prod_runtime else "/redoc",
    openapi_url=None if _is_prod_runtime else "/openapi.json",
    lifespan=lifespan,
)

# Idempotency cache: key -> (timestamp, status_code, body_bytes, headers_dict)
_idempotency_cache: Dict[str, Tuple[float, int, bytes, Dict[str, str]]] = {}

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_origin_regex=settings.extension_origin_regex,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allow_headers=[
        "Accept",
        "Authorization",
        "Content-Type",
        "Idempotency-Key",
        "Origin",
        "X-Device-ID", "X-Install-Key", "X-Install-Time", "X-Install-Proof",
        "X-Extension-Version",
        "X-FastAC-API-Key",
        "X-FastAC-Client",
        "X-FastAC-Model",
        "X-FastAC-Provider",
        "X-Metrics-Token",
        "X-Razorpay-Event-Id",
        "X-Razorpay-Signature",
        "X-Request-ID",
        "X-Requested-With",
    ],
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
        "X-FastAC-Latest-Extension-Version",
        "X-FastAC-Min-Extension-Version",
        "X-FastAC-Upgrade-Recommended",
    ],
)


def _build_idempotency_cache_key(request: Request, raw_key: str) -> str:
    """Scopes Idempotency-Key strictly by HTTP method, route path, and caller identity."""
    auth_hdr = request.headers.get("authorization", "") or request.cookies.get("fastac_access_token", "")
    if auth_hdr:
        caller_scope = hashlib.sha256(auth_hdr.encode("utf-8")).hexdigest()[:16]
    else:
        caller_scope = request.client.host if request.client else "anon"
    raw_scope = f"{request.method}:{request.url.path}:{caller_scope}:{raw_key}"
    return hashlib.sha256(raw_scope.encode("utf-8")).hexdigest()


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
    # Authentication mutations must never replay a cached token or cookie.
    is_auth = request.url.path.startswith(("/api/auth/", "/api/interaction/", "/api/subscription/", "/api/payments/", "/api/problem/", "/api/solution/", "/api/projects/", "/api/tasks/"))
    idempotency_key = None if is_auth else request.headers.get("idempotency-key")
    scoped_idem_key = _build_idempotency_cache_key(request, idempotency_key) if (idempotency_key and request.method == "POST") else None

    from app.services.platform_settings import get_platform_settings, sync_active_ai_provider_from_cache
    from app.services.upstash_service import UpstashRedisService
    from app.api.routes.extension_config import get_cached_ota_version_gate, parse_semver, sync_ota_cache_from_redis

    start_time = time.time()
    await sync_active_ai_provider_from_cache()
    await sync_ota_cache_from_redis()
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
        or path == "/api/payments/webhook"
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
    if scoped_idem_key:
        cached_body: bytes | None = None
        cached_status = 200
        cached_headers: Dict[str, str] = {}

        if UpstashRedisService._is_redis_configured():
            remote_idem = await UpstashRedisService.get_json(f"fa:idem:{scoped_idem_key}")
            if isinstance(remote_idem, dict) and "body_b64" in remote_idem:
                cached_body = base64.b64decode(remote_idem["body_b64"])
                cached_status = int(remote_idem.get("status_code", 200))
                cached_headers = dict(remote_idem.get("headers", {}))

        if cached_body is None:
            cached = _idempotency_cache.get(scoped_idem_key)
            if cached and (time.time() - cached[0]) < 15.0:
                _, cached_status, cached_body, cached_headers = cached

        if cached_body is not None and (request.headers.get("authorization") or request.cookies.get("fastac_access_token")):
            # Cached data must not remain readable after logout or credential
            # revocation. On denial let the endpoint return its normal error.
            from app.db.session import async_session_factory
            from app.services.entitlement_service import bearer_scheme, resolve_user_and_session
            try:
                async with async_session_factory() as db:
                    await resolve_user_and_session(
                        await bearer_scheme(request), db, request.headers.get("x-device-id"), request,
                    )
            except HTTPException:
                cached_body = None
        if cached_body is not None:
            logger.info("Idempotent request cache hit (key=%s)", scoped_idem_key[:12])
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
        duration_sec = time.time() - start_time
        duration_ms = round(duration_sec * 1000, 2)
        route_obj = request.scope.get("route")
        route_label = getattr(route_obj, "path", "__unmatched__")
        metrics.inc_counter(
            "fastac_http_requests_total",
            method=method,
            route=route_label,
            status_code=str(response.status_code),
        )
        metrics.observe_histogram(
            "fastac_http_request_duration_seconds",
            duration_sec,
            method=method,
            route=route_label,
        )
        logger.info("HTTP %s %s -> %d (%.2fms)", method, path, response.status_code, duration_ms)

        # Inject standard security headers
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer" if is_auth else "strict-origin-when-cross-origin"
        if is_auth:
            response.headers["Cache-Control"] = "private, no-store"
        response.headers["X-XSS-Protection"] = "1; mode=block"

        if settings.ENVIRONMENT == "production":
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"

        # Non-blocking OTA version signaling for extension clients sending X-Extension-Version
        ext_ver = (request.headers.get("x-extension-version") or "").strip()
        if ext_ver:
            latest_ver, min_ver = get_cached_ota_version_gate()
            response.headers["X-FastAC-Latest-Extension-Version"] = latest_ver
            response.headers["X-FastAC-Min-Extension-Version"] = min_ver
            response.headers["X-FastAC-Upgrade-Recommended"] = (
                "true" if parse_semver(ext_ver) < parse_semver(latest_ver) else "false"
            )

        # Never buffer Server-Sent Events streams inside idempotency cache
        is_sse = "text/event-stream" in (
            (getattr(response, "media_type", None) or response.headers.get("content-type") or "").lower()
        )
        if scoped_idem_key and response.status_code < 400 and not is_sse:
            now_ts = time.time()
            if len(_idempotency_cache) > 500:
                stale_keys = [k for k, v in _idempotency_cache.items() if (now_ts - v[0]) > 30.0]
                for k in stale_keys:
                    _idempotency_cache.pop(k, None)

            body_chunks = [chunk async for chunk in response.body_iterator]
            full_body = b"".join(body_chunks)
            headers_dict = dict(response.headers)
            if len(full_body) <= 262_144:
                _idempotency_cache[scoped_idem_key] = (
                    now_ts,
                    response.status_code,
                    full_body,
                    headers_dict,
                )
                if UpstashRedisService._is_redis_configured():
                    await UpstashRedisService.set_json(
                        f"fa:idem:{scoped_idem_key}",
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
            type(exc).__name__,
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
    error_code = getattr(exc, "error_code", None) or code_map.get(exc.status_code, f"HTTP_{exc.status_code}")
    request_id = getattr(request.state, "request_id", "unknown")

    headers = {**(exc.headers or {}), "X-Request-ID": request_id}
    retry_after = None
    if exc.status_code == 429:
        raw_retry = headers.get("Retry-After", "")
        retry_after = int(raw_retry) if raw_retry.isdigit() else 5
        headers["Retry-After"] = str(retry_after)

    return JSONResponse(
        status_code=exc.status_code,
        headers=headers,
        content={
            "success": False,
            "error_code": error_code,
            "detail": exc.detail,
            "request_id": request_id,
            "retry_after": retry_after,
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
    # Exception strings and SQL bind parameters may include credentials or billing data.
    logger.error("Unhandled %s on %s %s (request %s)", type(exc).__name__, request.method, request.url.path, request_id)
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


@app.get("/metrics", tags=["Observability"], include_in_schema=False)
async def prometheus_metrics(request: Request, db: AsyncSession = Depends(get_db)):
    """
    Prometheus text exposition endpoint guarded by either METRICS_SCRAPE_TOKEN
    or an authenticated platform ADMIN bearer token.
    """
    scrape_secret = (getattr(settings, "METRICS_SCRAPE_TOKEN", None) or "").strip()
    auth_header = (request.headers.get("authorization") or "").strip()
    metrics_token = (request.headers.get("x-metrics-token") or "").strip()

    if scrape_secret:
        if metrics_token and hmac.compare_digest(metrics_token, scrape_secret):
            return PlainTextResponse(metrics.render_prometheus(), media_type="text/plain; version=0.0.4; charset=utf-8")
        if auth_header.lower().startswith("bearer "):
            bearer_val = auth_header.split(None, 1)[1].strip()
            if bearer_val and hmac.compare_digest(bearer_val, scrape_secret):
                return PlainTextResponse(metrics.render_prometheus(), media_type="text/plain; version=0.0.4; charset=utf-8")

    if not auth_header.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required to access /metrics.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    from app.services.entitlement_service import resolve_user_and_session
    from app.models.enums import UserRole

    token = auth_header.split(None, 1)[1].strip()
    user, _ = await resolve_user_and_session(
        credentials=HTTPAuthorizationCredentials(scheme="Bearer", credentials=token),
        db=db,
        x_device_id=request.headers.get("x-device-id"),
        request=request,
    )
    if (user.role or "").upper() != UserRole.ADMIN.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin role or scrape token required to access metrics.",
        )

    return PlainTextResponse(metrics.render_prometheus(), media_type="text/plain; version=0.0.4; charset=utf-8")


@app.get("/", tags=["Root"])
async def root():
    return {
        "service": settings.SERVICE_NAME,
        "version": settings.SERVICE_VERSION,
        "environment": settings.ENVIRONMENT,
        "status": "operational",
        "api_docs": None if _is_prod_runtime else "/docs",
        "health_check": "/api/health",
        "readiness_check": "/api/ready",
    }
