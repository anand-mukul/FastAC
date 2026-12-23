"""
FastAC — Over-The-Air (OTA) Extension Config & Version Gate Endpoints
Delivers remote AI model catalogs, deprecation remaps, DOM selector overrides,
and soft/minimum extension version metadata without requiring binary CWS pushes.
"""

import copy
import json
import time
from typing import Any, Dict, List, Tuple
from fastapi import APIRouter, Depends, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.provider_manager import ProviderManager
from app.core.config import settings
from app.db.session import get_db
from app.models.feature_flag import FeatureFlag
from app.services.upstash_service import UpstashRedisService

router = APIRouter(prefix="/extension", tags=["Extension OTA"])

_OTA_REDIS_KEY = "fa:cfg:extension_ota"
_OTA_LOCAL_TTL_REDIS = 5.0
_OTA_LOCAL_TTL_NO_REDIS = 60.0
_OTA_REDIS_TTL_SECONDS = 3600
_ota_override_cache: Tuple[float, Dict[str, Any]] = (0.0, {})
_ota_redis_synced_at: float = 0.0

DEFAULT_DOM_SELECTORS: Dict[str, Dict[str, List[str]]] = {
    "codechef": {
        "compile_btn": [
            "button#compile_btn",
            "button[class*='_compile__btn_']",
            "[data-cy='run-btn']",
        ],
        "submit_btn": [
            "button#submit_btn",
            "button[class*='_submit__btn_']",
            "[data-cy='submit-btn']",
        ],
        "problem_container": [
            "#problem-statement",
            "div[class*='_problemBodyContent_']",
            "div[class*='_problemStatementWrapper_']",
            "div[class*='_problem-statement_']",
        ],
        "problem_title": [
            "#problem-statement h3.notranslate",
            "#problem-statement h2.notranslate",
            "[data-testid='problem-title']",
        ],
        "next_btn": [
            "button[data-testid*='next']",
            "a[data-testid*='next']",
            "#next-problem-btn",
        ],
    }
}


def get_default_model_remaps() -> Dict[str, str]:
    return {
        "deepseek-chat": "deepseek-flash",
        "deepseek-reasoner": "deepseek-v4-pro",
        "gpt-4o-mini": "gpt-6-luna",
        "gpt-4o": "gpt-6.1-terra",
        "gpt-4.1": "gpt-6.1-terra",
        "gpt-5-mini": "gpt-6-luna",
        "gemini-4-argon": "gemini-4-carbon",
        "gemini-3.5-flash": "gemini-3.5-flash-lite",
        "claude-3-5-sonnet-20241022": "claude-sonnet-5-5",
        "claude-3-7-sonnet-20250219": "claude-sonnet-5-5",
        "claude-3-5-haiku-20241022": "claude-haiku-5-5",
    }


def merge_dom_selectors(override_selectors: Any) -> Dict[str, Dict[str, List[str]]]:
    merged: Dict[str, Dict[str, List[str]]] = copy.deepcopy(DEFAULT_DOM_SELECTORS)
    if isinstance(override_selectors, dict):
        for platform, rules in override_selectors.items():
            if not isinstance(platform, str) or not isinstance(rules, dict):
                continue
            target_platform = merged.setdefault(platform.strip().lower(), {})
            for target_key, sel_list in rules.items():
                if isinstance(target_key, str) and isinstance(sel_list, list):
                    clean_sels = [s.strip() for s in sel_list if isinstance(s, str) and s.strip()]
                    if clean_sels:
                        target_platform[target_key.strip()] = clean_sels
    return merged


def _local_ota_ttl() -> float:
    return _OTA_LOCAL_TTL_REDIS if UpstashRedisService._is_redis_configured() else _OTA_LOCAL_TTL_NO_REDIS


def parse_semver(ver: str) -> Tuple[int, ...]:
    parts = []
    for seg in (ver or "").strip().lstrip("vV").split("."):
        digits = "".join(ch for ch in seg if ch.isdigit())
        if digits:
            parts.append(int(digits))
        else:
            break
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts[:3])


async def invalidate_and_publish_ota_overrides(
    overrides: Dict[str, Any],
    *,
    is_enabled: bool = True,
) -> None:
    """Immediately propagates OTA config updates across workers and Redis."""
    global _ota_override_cache, _ota_redis_synced_at
    effective = copy.deepcopy(overrides) if (is_enabled and isinstance(overrides, dict)) else {}
    now = time.time()
    _ota_override_cache = (now + _local_ota_ttl(), effective)
    _ota_redis_synced_at = now
    if UpstashRedisService._is_redis_configured():
        await UpstashRedisService.set_json(_OTA_REDIS_KEY, effective, ttl_seconds=_OTA_REDIS_TTL_SECONDS)


async def sync_ota_cache_from_redis() -> None:
    """Periodically syncs OTA overrides across multi-worker processes when Redis is active."""
    global _ota_override_cache, _ota_redis_synced_at
    now = time.time()
    if not UpstashRedisService._is_redis_configured() or (now - _ota_redis_synced_at) < _OTA_LOCAL_TTL_REDIS:
        return
    _ota_redis_synced_at = now
    remote = await UpstashRedisService.get_json(_OTA_REDIS_KEY)
    if isinstance(remote, dict):
        _ota_override_cache = (now + _OTA_LOCAL_TTL_REDIS, remote)


async def seed_ota_cache(db: AsyncSession) -> None:
    """Warms Redis and local OTA override cache directly from Postgres truth during server startup."""
    parsed, is_enabled, _ = await load_ota_flag_record(db)
    await invalidate_and_publish_ota_overrides(parsed, is_enabled=is_enabled)


def get_cached_ota_version_gate() -> Tuple[str, str]:
    """Non-blocking accessor returning active (latest_version, minimum_supported_version)."""
    overrides = _ota_override_cache[1] if isinstance(_ota_override_cache[1], dict) else {}
    latest_ver = str(overrides.get("latest_version") or settings.LATEST_EXTENSION_VERSION or "1.0.0")
    min_ver = str(overrides.get("minimum_supported_version") or settings.MIN_SUPPORTED_EXTENSION_VERSION or "1.0.0")
    return latest_ver, min_ver


async def load_ota_flag_record(db: AsyncSession) -> Tuple[Dict[str, Any], bool, Any]:
    """Reads raw extension_ota_config record and enabled state directly from DB."""
    res = await db.execute(select(FeatureFlag).where(FeatureFlag.key == "extension_ota_config"))
    flag = res.scalars().first()
    parsed: Dict[str, Any] = {}
    if flag and flag.description:
        try:
            candidate = json.loads(flag.description)
            if isinstance(candidate, dict):
                parsed = candidate
        except Exception:
            parsed = {}
    is_enabled = bool(flag.is_enabled) if flag else True
    updated_at = (flag.updated_at or flag.created_at) if flag else None
    return parsed, is_enabled, updated_at


async def _load_ota_overrides(db: AsyncSession) -> Dict[str, Any]:
    global _ota_override_cache, _ota_redis_synced_at
    now = time.time()
    if _ota_override_cache[0] > now:
        return _ota_override_cache[1]

    if UpstashRedisService._is_redis_configured():
        remote = await UpstashRedisService.get_json(_OTA_REDIS_KEY)
        if isinstance(remote, dict):
            _ota_override_cache = (now + _OTA_LOCAL_TTL_REDIS, remote)
            _ota_redis_synced_at = now
            return remote

    parsed, is_enabled, _ = await load_ota_flag_record(db)
    effective = parsed if is_enabled else {}

    _ota_override_cache = (now + _local_ota_ttl(), effective)
    _ota_redis_synced_at = now
    if UpstashRedisService._is_redis_configured():
        await UpstashRedisService.set_json(_OTA_REDIS_KEY, effective, ttl_seconds=_OTA_REDIS_TTL_SECONDS)
    return effective


@router.get("/config")
async def get_extension_ota_config(
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    """
    Returns cacheable signed-safe JSON configuration (models, remaps, DOM selector hints,
    and latest/min extension version gates) enabling instant zero-install OTA updates.
    """
    response.headers["Cache-Control"] = "public, max-age=300"
    overrides = await _load_ota_overrides(db)

    catalog = ProviderManager.get_providers_catalog()
    providers_map: Dict[str, Any] = {}
    for entry in catalog:
        pid = entry["id"]
        providers_map[pid] = {
            "name": entry["name"],
            "enabled": True,
            "default_model": entry["default_model"],
            "models": list(entry["models"]),
        }

    default_selectors = merge_dom_selectors(overrides.get("dom_selectors"))

    latest_ver = str(overrides.get("latest_version") or settings.LATEST_EXTENSION_VERSION or "1.0.0")
    min_ver = str(overrides.get("minimum_supported_version") or settings.MIN_SUPPORTED_EXTENSION_VERSION or "1.0.0")
    download_url = (
        overrides.get("download_url")
        or settings.EXTENSION_DOWNLOAD_URL
        or f"{settings.FRONTEND_URL.rstrip('/')}/downloads/fastac-extension.zip"
    )

    remaps = get_default_model_remaps()
    if isinstance(overrides.get("model_remaps"), dict):
        remaps.update(overrides["model_remaps"])

    return {
        "schema_version": 1,
        "latest_version": latest_ver,
        "minimum_supported_version": min_ver,
        "download_url": download_url,
        "release_notes": overrides.get("release_notes") or "Live AI model updates and reliability improvements.",
        "announcement": overrides.get("announcement"),
        "model_remaps": remaps,
        "providers": providers_map,
        "dom_selectors": default_selectors,
    }
