"""
FastAC — High-Load Auth, Device, Plan & Subscription Cache
Eliminates repeated PostgreSQL round-trips on authenticated hot paths using
short-TTL Redis snapshots paired with O(1) per-user epoch invalidation.
"""

from datetime import datetime
import time
from typing import Any, Dict, List, Optional, Tuple

from app.core.config import settings
from app.core.logging import get_logger
from app.core.metrics import metrics
from app.db.base import ensure_utc, utc_now
from app.models.enums import AccountStatus, DeviceStatus, SessionStatus, SubscriptionStatus
from app.models.session import UserSession
from app.models.subscription import Plan, Subscription
from app.models.user import User
from app.services.upstash_service import UpstashRedisService

logger = get_logger("fastac.auth_cache")

_SESSION_TTL_SECONDS = 30
_DEVICE_TTL_SECONDS = 45
_SUBSCRIPTION_TTL_SECONDS = 60
_PLAN_TTL_SECONDS = 300
_EPOCH_TTL_SECONDS = 86400

# Process-local short L1 cache for mostly-static Plan catalog records
_plan_local_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_memory_epoch_store: Dict[str, int] = {}


def _iso_or_none(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    normalized = ensure_utc(dt)
    return normalized.isoformat() if normalized else None


def _parse_dt(val: Optional[str]) -> Optional[datetime]:
    if not val:
        return None
    try:
        dt = datetime.fromisoformat(val)
        return ensure_utc(dt)
    except Exception:
        return None


class AuthCache:
    """Short-TTL auth/session/device/plan/subscription cache with atomic user-epoch invalidation."""

    @classmethod
    def _enabled(cls) -> bool:
        return settings.is_auth_cache_enabled

    @classmethod
    def _epoch_key(cls, user_id: str) -> str:
        return f"fa:auth:epoch:{user_id}"

    @classmethod
    def _session_key(cls, session_id: str) -> str:
        return f"fa:auth:sess:{session_id}"

    @classmethod
    def _device_key(cls, user_id: str, device_id: str) -> str:
        return f"fa:auth:dev:{user_id}:{device_id}"

    @classmethod
    def _subscription_key(cls, user_id: str) -> str:
        return f"fa:sub:user:{user_id}"

    @classmethod
    def _plan_key(cls, plan_id: str) -> str:
        return f"fa:plan:{plan_id.upper()}"

    @classmethod
    async def get_user_epoch(cls, user_id: str) -> int:
        if not cls._enabled():
            return 0
        if UpstashRedisService._is_redis_configured():
            raw = await UpstashRedisService.get_json(cls._epoch_key(user_id))
            try:
                return int(raw or 0)
            except (TypeError, ValueError):
                return 0
        return _memory_epoch_store.get(user_id, 0)

    @classmethod
    def _hydrate_user(cls, d: Dict[str, Any]) -> User:
        return User(
            id=d["id"],
            email=d["email"],
            display_name=d.get("display_name") or "Developer",
            role=d.get("role") or "USER",
            auth_provider=d.get("auth_provider") or "LOCAL",
            email_verified=bool(d.get("email_verified", False)),
            account_status=d.get("account_status") or AccountStatus.ACTIVE.value,
            created_at=_parse_dt(d.get("created_at")) or utc_now(),
            last_login_at=_parse_dt(d.get("last_login_at")),
        )

    @classmethod
    def _hydrate_session(cls, d: Dict[str, Any]) -> UserSession:
        return UserSession(
            id=d["id"],
            user_id=d["user_id"],
            device_id=d["device_id"],
            refresh_token_hash="",
            session_status=d.get("session_status") or SessionStatus.ACTIVE.value,
            created_at=_parse_dt(d.get("created_at")) or utc_now(),
            last_seen_at=_parse_dt(d.get("last_seen_at")) or utc_now(),
            expires_at=_parse_dt(d.get("expires_at")) or utc_now(),
        )

    @classmethod
    def _serialize_plan(cls, plan: Plan) -> Dict[str, Any]:
        return {
            "id": plan.id,
            "name": plan.name,
            "description": plan.description,
            "price": int(plan.price),
            "currency": plan.currency,
            "billing_interval": plan.billing_interval,
            "device_limit": int(plan.device_limit),
            "concurrent_session_limit": int(plan.concurrent_session_limit),
            "ai_usage_limit": int(plan.ai_usage_limit),
            "feature_entitlements": plan.feature_entitlements,
            "active": bool(plan.active),
        }

    @classmethod
    def _hydrate_plan(cls, d: Dict[str, Any]) -> Plan:
        return Plan(
            id=d["id"],
            name=d["name"],
            description=d["description"],
            price=int(d["price"]),
            currency=d.get("currency", "INR"),
            billing_interval=d.get("billing_interval", "DAY"),
            device_limit=int(d["device_limit"]),
            concurrent_session_limit=int(d["concurrent_session_limit"]),
            ai_usage_limit=int(d["ai_usage_limit"]),
            feature_entitlements=d.get("feature_entitlements", "[]"),
            active=bool(d.get("active", True)),
        )

    @classmethod
    async def get_auth_bundle(
        cls,
        user_id: str,
        session_id: str,
        target_device: Optional[str],
    ) -> Optional[Tuple[User, UserSession, Optional[str]]]:
        """
        Fetches cached (User, UserSession, device_status) in one single Redis pipeline/MGET round-trip.
        Returns None on cache miss, expired session, or epoch mismatch.
        """
        if not cls._enabled() or not UpstashRedisService._is_redis_configured():
            return None

        epoch_k = cls._epoch_key(user_id)
        sess_k = cls._session_key(session_id)
        keys: List[str] = [epoch_k, sess_k]
        dev_k: Optional[str] = None
        if target_device:
            dev_k = cls._device_key(user_id, target_device)
            keys.append(dev_k)

        bundle = await UpstashRedisService.mget_json(keys)
        try:
            current_epoch = int(bundle.get(epoch_k) or 0)
        except (TypeError, ValueError):
            current_epoch = 0

        sess_entry = bundle.get(sess_k)
        if not isinstance(sess_entry, dict) or int(sess_entry.get("epoch", -1)) != current_epoch:
            metrics.inc_counter("fastac_auth_cache_total", cache="session", result="miss")
            return None

        u_dict = sess_entry.get("user")
        s_dict = sess_entry.get("session")
        if not isinstance(u_dict, dict) or not isinstance(s_dict, dict):
            metrics.inc_counter("fastac_auth_cache_total", cache="session", result="miss")
            return None

        dev_status: Optional[str] = None
        if dev_k:
            dev_entry = bundle.get(dev_k)
            if not isinstance(dev_entry, dict) or int(dev_entry.get("epoch", -1)) != current_epoch:
                metrics.inc_counter("fastac_auth_cache_total", cache="device", result="miss")
                return None
            dev_status = str(dev_entry.get("device_status") or DeviceStatus.ACTIVE.value)

        user = cls._hydrate_user(u_dict)
        session = cls._hydrate_session(s_dict)
        now = utc_now()
        if session.user_id != user_id or (session.expires_at and session.expires_at <= now):
            metrics.inc_counter("fastac_auth_cache_total", cache="session", result="miss")
            return None

        metrics.inc_counter("fastac_auth_cache_total", cache="session", result="hit")
        if dev_k:
            metrics.inc_counter("fastac_auth_cache_total", cache="device", result="hit")
        return user, session, dev_status

    @classmethod
    async def set_auth_bundle(
        cls,
        user: User,
        session: UserSession,
        target_device: Optional[str],
        device_status: Optional[str],
    ) -> None:
        if not cls._enabled() or not UpstashRedisService._is_redis_configured():
            return

        epoch = await cls.get_user_epoch(user.id)
        sess_payload = {
            "epoch": epoch,
            "user": {
                "id": user.id,
                "email": user.email,
                "display_name": user.display_name,
                "role": user.role,
                "auth_provider": user.auth_provider,
                "email_verified": bool(user.email_verified),
                "account_status": user.account_status,
                "created_at": _iso_or_none(user.created_at),
                "last_login_at": _iso_or_none(user.last_login_at),
            },
            "session": {
                "id": session.id,
                "user_id": session.user_id,
                "device_id": session.device_id,
                "session_status": session.session_status,
                "created_at": _iso_or_none(session.created_at),
                "last_seen_at": _iso_or_none(session.last_seen_at),
                "expires_at": _iso_or_none(session.expires_at),
            },
        }
        await UpstashRedisService.set_json(cls._session_key(session.id), sess_payload, _SESSION_TTL_SECONDS)
        if target_device:
            dev_payload = {
                "epoch": epoch,
                "device_status": device_status or DeviceStatus.ACTIVE.value,
            }
            await UpstashRedisService.set_json(
                cls._device_key(user.id, target_device),
                dev_payload,
                _DEVICE_TTL_SECONDS,
            )

    @classmethod
    async def get_plan(cls, plan_id: str) -> Optional[Plan]:
        clean = (plan_id or "").strip().upper()
        if not clean:
            return None
        now = time.time()
        local = _plan_local_cache.get(clean)
        if local and local[0] > now:
            metrics.inc_counter("fastac_auth_cache_total", cache="plan", result="hit")
            return cls._hydrate_plan(local[1])

        if cls._enabled() and UpstashRedisService._is_redis_configured():
            cached = await UpstashRedisService.get_json(cls._plan_key(clean))
            if isinstance(cached, dict) and "id" in cached:
                _plan_local_cache[clean] = (now + _PLAN_TTL_SECONDS, cached)
                metrics.inc_counter("fastac_auth_cache_total", cache="plan", result="hit")
                return cls._hydrate_plan(cached)

        metrics.inc_counter("fastac_auth_cache_total", cache="plan", result="miss")
        return None

    @classmethod
    async def set_plan(cls, plan: Plan, requested_id: Optional[str] = None) -> None:
        if not plan:
            return
        serialized = cls._serialize_plan(plan)
        exp = time.time() + _PLAN_TTL_SECONDS
        keys_to_cache = {plan.id.upper()}
        if requested_id and requested_id.strip():
            keys_to_cache.add(requested_id.strip().upper())
        for k in keys_to_cache:
            _plan_local_cache[k] = (exp, serialized)
            if cls._enabled() and UpstashRedisService._is_redis_configured():
                await UpstashRedisService.set_json(cls._plan_key(k), serialized, _PLAN_TTL_SECONDS)

    @classmethod
    async def get_subscription(cls, user_id: str) -> Optional[Subscription]:
        if not cls._enabled() or not UpstashRedisService._is_redis_configured():
            return None

        sub_k = cls._subscription_key(user_id)
        epoch_k = cls._epoch_key(user_id)
        res = await UpstashRedisService.mget_json([epoch_k, sub_k])
        try:
            current_epoch = int(res.get(epoch_k) or 0)
        except (TypeError, ValueError):
            current_epoch = 0

        entry = res.get(sub_k)
        if not isinstance(entry, dict) or int(entry.get("epoch", -1)) != current_epoch:
            metrics.inc_counter("fastac_auth_cache_total", cache="subscription", result="miss")
            return None

        sub_dict = entry.get("subscription")
        if not isinstance(sub_dict, dict):
            metrics.inc_counter("fastac_auth_cache_total", cache="subscription", result="miss")
            return None

        period_end = _parse_dt(sub_dict.get("current_period_end"))
        plan_id = str(sub_dict.get("plan_id") or "")
        if plan_id.upper() not in ("FREE", "FREE_TIER") and period_end and period_end <= utc_now():
            metrics.inc_counter("fastac_auth_cache_total", cache="subscription", result="miss")
            return None

        metrics.inc_counter("fastac_auth_cache_total", cache="subscription", result="hit")
        return Subscription(
            id=sub_dict["id"],
            user_id=sub_dict["user_id"],
            plan_id=plan_id,
            billing_provider=sub_dict.get("billing_provider") or "system",
            provider_subscription_id=sub_dict.get("provider_subscription_id"),
            status=sub_dict.get("status") or SubscriptionStatus.ACTIVE.value,
            current_period_start=_parse_dt(sub_dict.get("current_period_start")) or utc_now(),
            current_period_end=period_end,
            cancel_at_period_end=bool(sub_dict.get("cancel_at_period_end", False)),
        )

    @classmethod
    async def set_subscription(cls, user_id: str, sub: Subscription) -> None:
        if not cls._enabled() or not UpstashRedisService._is_redis_configured() or not sub:
            return
        epoch = await cls.get_user_epoch(user_id)
        payload = {
            "epoch": epoch,
            "subscription": {
                "id": sub.id,
                "user_id": sub.user_id,
                "plan_id": sub.plan_id,
                "billing_provider": sub.billing_provider,
                "provider_subscription_id": sub.provider_subscription_id,
                "status": sub.status,
                "current_period_start": _iso_or_none(sub.current_period_start),
                "current_period_end": _iso_or_none(sub.current_period_end),
                "cancel_at_period_end": bool(sub.cancel_at_period_end),
            },
        }
        await UpstashRedisService.set_json(cls._subscription_key(user_id), payload, _SUBSCRIPTION_TTL_SECONDS)

    @classmethod
    async def invalidate_session(cls, session_id: Optional[str]) -> None:
        if not session_id or not UpstashRedisService._is_redis_configured():
            return
        await UpstashRedisService.delete_key(cls._session_key(session_id))
        metrics.inc_counter("fastac_auth_cache_total", cache="session", result="invalidated")

    @classmethod
    async def invalidate_device(cls, user_id: str, device_id: str) -> None:
        if not UpstashRedisService._is_redis_configured():
            return
        await UpstashRedisService.delete_key(cls._device_key(user_id, device_id))
        metrics.inc_counter("fastac_auth_cache_total", cache="device", result="invalidated")

    @classmethod
    async def invalidate_user(cls, user_id: str) -> None:
        """Atomically invalidates all cached sessions, device checks, and subscription snapshots for user_id."""
        metrics.inc_counter("fastac_auth_cache_total", cache="session", result="invalidated")
        if UpstashRedisService._is_redis_configured():
            await UpstashRedisService.incr_with_ttl(cls._epoch_key(user_id), ttl_seconds=_EPOCH_TTL_SECONDS)
            await UpstashRedisService.delete_key(cls._subscription_key(user_id))
        else:
            _memory_epoch_store[user_id] = _memory_epoch_store.get(user_id, 0) + 1

    @classmethod
    async def invalidate_subscription(cls, user_id: str) -> None:
        metrics.inc_counter("fastac_auth_cache_total", cache="subscription", result="invalidated")
        if UpstashRedisService._is_redis_configured():
            await UpstashRedisService.delete_key(cls._subscription_key(user_id))

    @classmethod
    async def invalidate_plans(cls) -> None:
        _plan_local_cache.clear()
        metrics.inc_counter("fastac_auth_cache_total", cache="plan", result="invalidated")
        if UpstashRedisService._is_redis_configured():
            keys = await UpstashRedisService.scan_keys("fa:plan:*", count=50, max_keys=200)
            for k in keys:
                await UpstashRedisService.delete_key(k)
