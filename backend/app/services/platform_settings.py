"""Shared platform settings, AI routing config, top-up pack config, and Redis multi-worker sync."""

import json
import time
from typing import Any, Dict, Optional
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.provider_manager import ALLOWED_PROVIDERS, PROVIDER_MODELS, ProviderManager
from app.db.base import utc_now
from app.models.feature_flag import FeatureFlag
from app.services.upstash_service import UpstashRedisService

DEFAULT_PLATFORM_SETTINGS: Dict[str, Any] = {
    "maintenance_mode": False,
    "announcement_banner": None,
    "daily_ai_request_global_cap": 100000,
    "allow_new_registrations": True,
}


def default_ai_routing_config() -> Dict[str, Any]:
    return {
        "priority": list(ALLOWED_PROVIDERS),
        "providers": {
            pid: {
                "enabled": pid != "anthropic",
                "standard_model": PROVIDER_MODELS[pid]["default_model"],
                "heavy_model": PROVIDER_MODELS[pid]["default_heavy_model"],
            }
            for pid in ALLOWED_PROVIDERS
        },
        "heavy_routing_enabled": True,
    }


DEFAULT_TOPUP_PACKS_CONFIG: Dict[str, Any] = {
    "enabled": False,
    "packs": [
        {"id": "BOOST_20", "name": "Boost 20", "requests": 20, "price_paise": 1500, "active": True},
        {"id": "BOOST_50", "name": "Boost 50", "requests": 50, "price_paise": 3500, "active": True},
    ],
}

_settings_cache: Optional[Dict[str, Any]] = None
_settings_cached_at: float = 0.0
_routing_cache: Optional[Dict[str, Any]] = None
_routing_cached_at: float = 0.0
_topup_cache: Optional[Dict[str, Any]] = None
_topup_cached_at: float = 0.0
_job_runs_local: Dict[str, Dict[str, Any]] = {}


def _normalize_routing(raw: Dict[str, Any]) -> Dict[str, Any]:
    base = default_ai_routing_config()
    raw_priority = raw.get("priority") or []
    priority = []
    for item in raw_priority:
        pid = "anthropic" if item == "claude" else str(item).lower().strip()
        if pid in ALLOWED_PROVIDERS and pid not in priority:
            priority.append(pid)
    for pid in ALLOWED_PROVIDERS:
        if pid not in priority:
            priority.append(pid)
    base["priority"] = priority
    if "heavy_routing_enabled" in raw:
        base["heavy_routing_enabled"] = bool(raw["heavy_routing_enabled"])
    raw_providers = raw.get("providers") or {}
    for pid in ALLOWED_PROVIDERS:
        entry = raw_providers.get(pid)
        if isinstance(entry, dict):
            meta = PROVIDER_MODELS[pid]
            allowed_models = {*meta["standard_models"], *meta["heavy_models"]}
            std = entry.get("standard_model")
            hvy = entry.get("heavy_model")
            base["providers"][pid] = {
                "enabled": bool(entry.get("enabled", base["providers"][pid]["enabled"])),
                "standard_model": std if std in allowed_models else meta["default_model"],
                "heavy_model": hvy if hvy in allowed_models else meta["default_heavy_model"],
            }
    return base


async def _load_flag_json(db: Optional[AsyncSession], key: str) -> Optional[Dict[str, Any]]:
    if db is None:
        return None
    flag = (await db.execute(select(FeatureFlag).where(FeatureFlag.key == key))).scalars().first()
    if flag and flag.description:
        try:
            parsed = json.loads(flag.description)
            if isinstance(parsed, dict):
                return parsed
        except Exception:
            pass
    return None


async def get_platform_settings(db: Optional[AsyncSession] = None) -> Dict[str, Any]:
    global _settings_cache, _settings_cached_at
    now = time.time()
    if _settings_cache is not None and (now - _settings_cached_at) < 10.0:
        return _settings_cache

    if UpstashRedisService._is_redis_configured():
        remote = await UpstashRedisService.get_json("fa:cfg:platform_settings")
        if isinstance(remote, dict):
            _settings_cache = {**DEFAULT_PLATFORM_SETTINGS, **remote}
            _settings_cached_at = now
            return _settings_cache

    parsed = await _load_flag_json(db, "global_platform_settings")
    if parsed is not None:
        merged = {**DEFAULT_PLATFORM_SETTINGS, **parsed}
        _settings_cache = merged
        _settings_cached_at = now
        await UpstashRedisService.set_json("fa:cfg:platform_settings", merged, ttl_seconds=60)
        return merged

    _settings_cache = dict(DEFAULT_PLATFORM_SETTINGS)
    _settings_cached_at = now
    if db is not None and UpstashRedisService._is_redis_configured():
        await UpstashRedisService.set_json("fa:cfg:platform_settings", _settings_cache, ttl_seconds=60)
    return _settings_cache


async def get_ai_routing_config(db: Optional[AsyncSession] = None) -> Dict[str, Any]:
    global _routing_cache, _routing_cached_at
    now = time.time()
    if _routing_cache is not None and (now - _routing_cached_at) < 5.0:
        return _routing_cache

    if UpstashRedisService._is_redis_configured():
        remote = await UpstashRedisService.get_json("fa:cfg:ai_routing_config")
        if isinstance(remote, dict):
            _routing_cache = _normalize_routing(remote)
            _routing_cached_at = now
            return _routing_cache

    parsed = await _load_flag_json(db, "ai_routing_config")
    merged = _normalize_routing(parsed or {})
    _routing_cache = merged
    _routing_cached_at = now
    if db is not None and UpstashRedisService._is_redis_configured():
        await UpstashRedisService.set_json("fa:cfg:ai_routing_config", merged, ttl_seconds=3600)
    return merged


async def publish_ai_routing_config(cfg: Dict[str, Any]) -> Dict[str, Any]:
    global _routing_cache, _routing_cached_at
    merged = _normalize_routing(cfg)
    _routing_cache = merged
    _routing_cached_at = time.time()
    first = next((pid for pid in merged["priority"] if merged["providers"][pid]["enabled"]), "deepseek")
    ProviderManager.set_default_provider_name(
        first,
        merged["providers"][first]["standard_model"],
        clear_override=False,
    )
    await UpstashRedisService.set_json("fa:cfg:ai_routing_config", merged, ttl_seconds=3600)
    return merged


async def get_topup_packs_config(db: Optional[AsyncSession] = None) -> Dict[str, Any]:
    global _topup_cache, _topup_cached_at
    now = time.time()
    if _topup_cache is not None and (now - _topup_cached_at) < 10.0:
        return _topup_cache

    if UpstashRedisService._is_redis_configured():
        remote = await UpstashRedisService.get_json("fa:cfg:topup_packs_config")
        if isinstance(remote, dict):
            _topup_cache = remote
            _topup_cached_at = now
            return remote

    parsed = await _load_flag_json(db, "topup_packs_config")
    merged = parsed if isinstance(parsed, dict) and isinstance(parsed.get("packs"), list) else dict(DEFAULT_TOPUP_PACKS_CONFIG)
    _topup_cache = merged
    _topup_cached_at = now
    if db is not None and UpstashRedisService._is_redis_configured():
        await UpstashRedisService.set_json("fa:cfg:topup_packs_config", merged, ttl_seconds=60)
    return merged


async def publish_topup_packs_config(cfg: Dict[str, Any]) -> None:
    global _topup_cache, _topup_cached_at
    _topup_cache = cfg
    _topup_cached_at = time.time()
    await UpstashRedisService.set_json("fa:cfg:topup_packs_config", cfg, ttl_seconds=60)


async def seed_platform_settings_cache(db: AsyncSession) -> None:
    global _settings_cache, _settings_cached_at, _routing_cache, _routing_cached_at, _topup_cache, _topup_cached_at
    _settings_cache = _routing_cache = _topup_cache = None
    _settings_cached_at = _routing_cached_at = _topup_cached_at = 0.0
    await get_platform_settings(db)
    await get_ai_routing_config(db)
    await get_topup_packs_config(db)


async def update_cached_platform_settings(settings_dict: Dict[str, Any]) -> None:
    global _settings_cache, _settings_cached_at
    merged = {**DEFAULT_PLATFORM_SETTINGS, **settings_dict}
    _settings_cache = merged
    _settings_cached_at = time.time()
    await UpstashRedisService.set_json("fa:cfg:platform_settings", merged, ttl_seconds=60)


async def sync_active_ai_provider_from_cache() -> None:
    now = time.time()
    if not UpstashRedisService._is_redis_configured() or (now - _routing_cached_at) < 5.0:
        return
    cfg = await get_ai_routing_config()
    first = next((pid for pid in cfg["priority"] if cfg["providers"][pid]["enabled"]), None)
    if first:
        cur_p = ProviderManager.get_default_provider_name()
        cur_m = ProviderManager.get_default_model_name()
        target_m = cfg["providers"][first]["standard_model"]
        if first != cur_p or target_m != cur_m:
            ProviderManager.set_default_provider_name(first, target_m, clear_override=False)


async def record_job_run(job_id: str, duration_ms: float, status_str: str, details: Dict[str, Any]) -> None:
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
    if UpstashRedisService._is_redis_configured():
        remote = await UpstashRedisService.get_json(f"fa:jobs:{job_id}")
        if isinstance(remote, dict):
            return remote
    return _job_runs_local.get(job_id)
