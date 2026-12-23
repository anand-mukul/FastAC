"""
FastAC — Health & System Diagnostics Endpoints
"""

import time
from typing import Any, Dict, Tuple
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.ext.asyncio import AsyncSession
from app.schemas.common import HealthResponse, AIStatusResponse
from app.ai.provider import AIProvider
from app.ai.provider_manager import ProviderManager
from app.core.config import settings
from app.core.logging import logger
from app.core.security import check_rate_limit_async, resolve_rate_limit_client_id
from app.db.session import check_db_health, get_db
from app.services.entitlement_service import (
    resolve_authorized_provider,
    resolve_user_and_session,
)

router = APIRouter(tags=["Health & Status"])

_AI_STATUS_CACHE_TTL_SECONDS = 60
_AI_STATUS_FAILURE_CACHE_TTL_SECONDS = 30
_ai_status_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_SENSITIVE_STATUS_KEYS = {"api_key", "secret", "token", "password"}


def _sanitize_status_details(status_info: Dict[str, Any]) -> Dict[str, Any]:
    return {k: v for k, v in status_info.items() if k not in _SENSITIVE_STATUS_KEYS}


async def _get_ai_status_with_cache(provider: AIProvider, use_cache: bool) -> Dict[str, Any]:
    """
    Executes provider connectivity check, caching non-BYOK non-test status checks across
    workers so unauthenticated startup probes cannot drain paid LLM credits.
    """
    cache_key = f"fa:ai_status:{provider.provider_name}:{provider.model_name}"
    if use_cache:
        now = time.time()
        local_entry = _ai_status_cache.get(cache_key)
        if local_entry and local_entry[0] > now:
            return local_entry[1]

        from app.services.upstash_service import UpstashRedisService

        if UpstashRedisService._is_redis_configured():
            cached = await UpstashRedisService.get_json(cache_key)
            if isinstance(cached, dict) and "available" in cached:
                _ai_status_cache[cache_key] = (now + _AI_STATUS_CACHE_TTL_SECONDS, cached)
                return cached

    status_info = _sanitize_status_details(await provider.check_connection())
    if use_cache:
        ttl = _AI_STATUS_CACHE_TTL_SECONDS if status_info.get("available") else _AI_STATUS_FAILURE_CACHE_TTL_SECONDS
        _ai_status_cache[cache_key] = (time.time() + ttl, status_info)
        from app.services.upstash_service import UpstashRedisService

        if UpstashRedisService._is_redis_configured():
            await UpstashRedisService.set_json(cache_key, status_info, ttl_seconds=ttl)

    return status_info


@router.get("/health", response_model=HealthResponse)
async def health_check():
    """
    Returns general backend health and runtime metadata.
    """
    return HealthResponse(
        status="healthy",
        service=settings.SERVICE_NAME,
        version=settings.SERVICE_VERSION,
        timestamp=time.time(),
    )


@router.get("/ready")
async def readiness_check():
    """
    Readiness probe for container orchestrators (Kubernetes / Docker) and reverse proxies.
    Verifies database pool, Redis connectivity, and local provider credential readiness
    without triggering outbound LLM completions.
    """
    try:
        db_health = await check_db_health()
        provider = ProviderManager.get_provider()
        configured = provider.is_configured()
        from app.services.upstash_service import UpstashRedisService
        redis_health = await UpstashRedisService.check_connection()
        is_ready = configured and db_health.get("status") == "healthy"
        return {
            "status": "ready" if is_ready else "degraded",
            "environment": settings.ENVIRONMENT,
            "database": db_health,
            "provider": provider.provider_name,
            "model": provider.model_name,
            "provider_configured": configured,
            "redis": redis_health,
            "timestamp": time.time(),
        }
    except Exception as exc:
        logger.warning(f"Readiness probe encountered error: {exc}")
        return {
            "status": "unhealthy",
            "environment": settings.ENVIRONMENT,
            "error": "Service dependencies are unavailable or degraded.",
            "timestamp": time.time(),
        }


@router.get("/ai/status", response_model=AIStatusResponse)
async def ai_status(request: Request, db: AsyncSession = Depends(get_db)):
    from app.services.platform_settings import get_ai_routing_config

    await check_rate_limit_async(resolve_rate_limit_client_id(request))
    auth_header = (request.headers.get("authorization") or "").strip()
    is_admin = False
    if auth_header:
        parts = auth_header.split(None, 1)
        if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Malformed Authorization header.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        creds = HTTPAuthorizationCredentials(scheme="Bearer", credentials=parts[1].strip())
        user, _ = await resolve_user_and_session(
            credentials=creds,
            db=db,
            x_device_id=request.headers.get("x-device-id"),
            request=request,
        )
        is_admin = (user.role or "").upper() == "ADMIN"

    if is_admin:
        provider_override = request.query_params.get("provider") or request.headers.get("x-fastac-provider")
        model_override = request.query_params.get("model") or request.headers.get("x-fastac-model")
        provider = await resolve_authorized_provider(
            request=request, user=user, db=db,
            provider_override=provider_override, model_override=model_override,
        )
    else:
        routing_cfg = await get_ai_routing_config(db)
        priority = routing_cfg.get("priority") or ["deepseek"]
        providers_cfg = routing_cfg.get("providers") or {}
        first = next(
            (pid for pid in priority if providers_cfg.get(pid, {}).get("enabled", True) and ProviderManager.is_provider_configured(pid)),
            "deepseek",
        )
        provider = ProviderManager.get_provider(
            override=first,
            model_override=providers_cfg.get(first, {}).get("standard_model"),
        )

    use_cache = settings.ENVIRONMENT != "test" and provider.provider_name != "mock"
    status_info = await _get_ai_status_with_cache(provider, use_cache=use_cache)
    return AIStatusResponse(
        provider=provider.provider_name,
        model=provider.model_name,
        available=status_info.get("available", False),
        is_mock=(provider.provider_name == "mock"),
        details=_sanitize_status_details(status_info),
    )


@router.get("/ai/catalog")
async def ai_catalog():
    providers = {}
    for entry in ProviderManager.get_providers_catalog():
        providers[entry["id"]] = {
            "name": entry["name"],
            "enabled": entry["configured"],
            "badge": "Available" if entry["configured"] else "Key Required",
            "models": entry["models"],
            "standard_models": entry["standard_models"],
            "heavy_models": entry["heavy_models"],
            "default_model": entry["default_model"],
            "default_heavy_model": entry["default_heavy_model"],
        }
    return {"providers": providers}

