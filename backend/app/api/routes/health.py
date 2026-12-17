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
    """
    Checks status/connectivity of the configured AI provider with rate limiting,
    authentication enforcement on paid/BYOK probes, and shared status caching.
    """
    provider_override = (
        request.query_params.get("provider")
        or request.headers.get("x-fastac-provider")
    )
    model_override = (
        request.query_params.get("model")
        or request.headers.get("x-fastac-model")
    )
    api_key_override = (request.headers.get("x-fastac-api-key") or "").strip() or None
    auth_header = (request.headers.get("authorization") or "").strip()

    # Never allow unauthenticated callers to use FastAC as an API-key oracle
    if api_key_override and not auth_header:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required to supply custom API keys.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    await check_rate_limit_async(resolve_rate_limit_client_id(request))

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
        provider = await resolve_authorized_provider(
            request=request,
            user=user,
            db=db,
            provider_override=provider_override,
            model_override=model_override,
            api_key_override=api_key_override,
        )
    else:
        safe_provider = provider_override
        safe_model = model_override
        if settings.ENVIRONMENT != "test":
            from app.ai.openrouter_provider import DEFAULT_FREE_MODEL, is_free_openrouter_model, remap_free_model

            if safe_provider:
                norm_provider = safe_provider.lower().strip()
                if norm_provider not in ("openrouter", "free", "managed"):
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail="Authentication required to probe paid AI providers.",
                        headers={"WWW-Authenticate": "Bearer"},
                    )
                safe_provider = "openrouter"
            else:
                safe_provider = "openrouter"

            if safe_model:
                remapped = remap_free_model(safe_model.strip())
                if not is_free_openrouter_model(remapped):
                    raise HTTPException(
                        status_code=status.HTTP_401_UNAUTHORIZED,
                        detail="Authentication required to probe non-free AI models.",
                        headers={"WWW-Authenticate": "Bearer"},
                    )
                safe_model = remapped
            else:
                safe_model = DEFAULT_FREE_MODEL

        provider = ProviderManager.get_provider(
            override=safe_provider,
            model_override=safe_model,
            api_key_override=None,
        )

    use_cache = (
        settings.ENVIRONMENT != "test"
        and not bool(api_key_override or getattr(provider, "_is_byok", False))
        and provider.provider_name != "mock"
    )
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
    """
    Returns available AI providers, supported model profiles, and capabilities.
    """
    from app.ai.openrouter_provider import ACTIVE_FREE_MODELS

    return {
        "providers": {
            "gemini": {
                "name": "Google Gemini",
                "enabled": True,
                "badge": "Available",
                "models": [
                    "gemini-3.8-flash",
                    "gemini-4-hydrogen",
                    "gemini-4-neon",
                    "gemini-4-carbon",
                    "gemini-3.5-flash-lite",
                ],
            },
            "openai": {
                "name": "OpenAI",
                "enabled": True,
                "badge": "Available",
                "models": ["gpt-5.4-mini", "gpt-6.2-sol", "gpt-6.3-astra", "gpt-4o-mini", "gpt-4o", "o3-mini"],
            },
            "openrouter": {
                "name": "OpenRouter",
                "enabled": True,
                "badge": "Available",
                "models": [
                    *ACTIVE_FREE_MODELS,
                    "anthropic/claude-sonnet-5.5",
                    "anthropic/claude-sonnet-4.6",
                    "openai/gpt-5.4-mini",
                    "openai/gpt-4o-mini",
                    "deepseek/deepseek-v4.1-flash",
                    "deepseek/deepseek-v4-pro",
                    "deepseek/deepseek-r1-0528",
                    "deepseek/deepseek-chat",
                    "google/gemini-3.8-flash",
                    "google/gemini-4-hydrogen",
                    "x-ai/grok-4.7",
                    "meta-llama/llama-3.3-70b-instruct",
                ],
            },
            "anthropic": {
                "name": "Claude",
                "enabled": True,
                "badge": "Available" if (settings.ANTHROPIC_API_KEY and not settings.ANTHROPIC_API_KEY.startswith("your_")) else "BYOK / Key Required",
                "models": ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5", "claude-fable-5-2"],
            },
            "deepseek": {
                "name": "DeepSeek",
                "enabled": True,
                "badge": "Available" if (settings.DEEPSEEK_API_KEY and not settings.DEEPSEEK_API_KEY.startswith("your_")) else "BYOK / Key Required",
                "models": ["deepseek-flash", "deepseek-v4-pro", "deepseek-chat", "deepseek-reasoner"],
            },
            "xai": {
                "name": "Grok",
                "enabled": True,
                "badge": "Available" if (settings.XAI_API_KEY and not settings.XAI_API_KEY.startswith("your_")) else "BYOK / Key Required",
                "models": ["grok-4-1-fast", "grok-4.7", "grok-4", "grok-4.20-reasoning-gv2"],
            },
        }
    }

