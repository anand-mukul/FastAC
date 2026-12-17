"""
FastAC — Shared Platform Settings, Active Provider Sync & Job Telemetry
Coordinates multi-worker global settings, maintenance flags, and job run metadata via Redis + DB.
"""

import json
import time
from typing import Any, Dict, Optional
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.provider_manager import ProviderManager
from app.db.base import utc_now
from app.models.feature_flag import FeatureFlag
from app.services.upstash_service import UpstashRedisService

DEFAULT_PLATFORM_SETTINGS: Dict[str, Any] = {
    "maintenance_mode": False,
    "announcement_banner": None,
    "daily_ai_request_global_cap": 100000,
    "allow_new_registrations": True,
}

_settings_cache: Optional[Dict[str, Any]] = None
_settings_cached_at: float = 0.0
_provider_synced_at: float = 0.0
_job_runs_local: Dict[str, Dict[str, Any]] = {}


async def get_platform_settings(db: Optional[AsyncSession] = None) -> Dict[str, Any]:
    """Loads global platform settings with Redis/short-TTL caching."""
    global _settings_cache, _settings_cached_at
    now = time.time()
    if _settings_cache is not None and (now - _settings_cached_at) < 10.0:
        return _settings_cache

    if UpstashRedisService._is_redis_configured():
        remote = await UpstashRedisService.get_json("fa:cfg:platform_settings")
        if isinstance(remote, dict):
            merged = {**DEFAULT_PLATFORM_SETTINGS, **remote}
            _settings_cache = merged
            _settings_cached_at = now
            return merged

    if db is not None:
        res = await db.execute(select(FeatureFlag).where(FeatureFlag.key == "global_platform_settings"))
        flag = res.scalars().first()
        if flag and flag.description:
            try:
                parsed = json.loads(flag.description)
                merged = {**DEFAULT_PLATFORM_SETTINGS, **parsed}
                _settings_cache = merged
                _settings_cached_at = now
                await UpstashRedisService.set_json("fa:cfg:platform_settings", merged, ttl_seconds=60)
                return merged
            except Exception:
                pass

    default_copy = dict(DEFAULT_PLATFORM_SETTINGS)
    _settings_cache = default_copy
    _settings_cached_at = now
    if db is not None and UpstashRedisService._is_redis_configured():
        await UpstashRedisService.set_json("fa:cfg:platform_settings", default_copy, ttl_seconds=60)
    return default_copy


async def seed_platform_settings_cache(db: AsyncSession) -> None:
    """Warms Redis and local settings cache at startup to prevent initial request cache misses."""
    global _settings_cache, _settings_cached_at
    _settings_cache = None
    _settings_cached_at = 0.0
    await get_platform_settings(db)


async def update_cached_platform_settings(settings_dict: Dict[str, Any]) -> None:
    """Propagates platform settings changes across workers immediately."""
    global _settings_cache, _settings_cached_at
    merged = {**DEFAULT_PLATFORM_SETTINGS, **settings_dict}
    _settings_cache = merged
    _settings_cached_at = time.time()
    await UpstashRedisService.set_json("fa:cfg:platform_settings", merged, ttl_seconds=60)


async def publish_active_ai_provider(provider_name: str, model_name: Optional[str]) -> None:
    """Publishes active default AI provider switch to Redis for multi-worker propagation."""
    await UpstashRedisService.set_json(
        "fa:cfg:active_ai_provider",
        {"provider": provider_name, "model": model_name},
        ttl_seconds=3600,
    )


async def sync_active_ai_provider_from_cache() -> None:
    """Syncs ProviderManager default override across workers every 5 seconds when Redis is active."""
    global _provider_synced_at
    now = time.time()
    if not UpstashRedisService._is_redis_configured() or (now - _provider_synced_at) < 5.0:
        return
    _provider_synced_at = now
    remote = await UpstashRedisService.get_json("fa:cfg:active_ai_provider")
    if isinstance(remote, dict) and remote.get("provider"):
        cur_p = ProviderManager.get_default_provider_name()
        cur_m = ProviderManager.get_default_model_name()
        if remote["provider"] != cur_p or remote.get("model") != cur_m:
            ProviderManager.set_default_provider_name(
                remote["provider"],
                remote.get("model"),
                clear_override=False,
            )


async def record_job_run(job_id: str, duration_ms: float, status_str: str, details: Dict[str, Any]) -> None:
    """Records real execution metrics for background jobs."""
    entry = {
        "id": job_id,
        "status": status_str,
        "last_run_at": utc_now().isoformat(),
        "duration_ms": round(duration_ms, 2),
        "details": details,
    }
    _job_runs_local[job_id] = entry
    await UpstashRedisService.set_json(f"fa:jobs:{job_id}", entry, ttl_seconds=86400)


async def get_job_run(job_id: str) -> Optional[Dict[str, Any]]:
    """Retrieves real execution metrics for a background job if recorded."""
    if UpstashRedisService._is_redis_configured():
        remote = await UpstashRedisService.get_json(f"fa:jobs:{job_id}")
        if isinstance(remote, dict):
            return remote
    return _job_runs_local.get(job_id)
