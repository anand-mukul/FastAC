"""
FastAC — Entitlement & Access Control Dependencies (Layer 4)
FastAPI dependency injectors for verifying user auth, device state, feature permissions, and usage quotas.
"""

import json
import urllib.parse
from datetime import datetime, timezone
from typing import Optional, Tuple
from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select, and_, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import decode_access_token
from app.db.base import generate_uuid, utc_now, ensure_utc
from app.db.session import get_db
from app.models.user import User
from app.models.device import UserDevice
from app.models.session import UserSession
from app.models.subscription import Plan, Subscription, UsageRecord
from app.models.enums import AccountStatus, DeviceStatus, SessionStatus, UserRole
from app.services.auth_cache import AuthCache
from app.services.subscription_service import SubscriptionService

PRIVILEGED_ROLES = {
    UserRole.ADMIN.value,
}

bearer_scheme = HTTPBearer(auto_error=False)


async def resolve_user_and_session(
    credentials: Optional[HTTPAuthorizationCredentials],
    db: AsyncSession,
    x_device_id: Optional[str] = None,
    request: Optional[Request] = None,
) -> Tuple[User, UserSession]:
    """
    Validates JWT access token, checks user account status, verifies session is active,
    and checks device registration status (leveraging request coalescing and AuthCache).
    """
    if request is not None:
        cached_ctx = getattr(request.state, "fastac_user_session", None)
        if cached_ctx is not None:
            return cached_ctx

    if not credentials and request is not None:
        cookie_token = (request.cookies.get("fastac_access_token") or "").strip()
        if cookie_token:
            if request.method in ("POST", "PUT", "PATCH", "DELETE"):
                has_csrf_hdr = (request.headers.get("x-requested-with") or "").strip() == "FastACWeb"
                raw_origin = (request.headers.get("origin") or request.headers.get("referer") or "").strip()
                allowed_origins = set()
                for entry in list(settings.cors_origins) + ([settings.FRONTEND_URL] if settings.FRONTEND_URL else []):
                    if not entry:
                        continue
                    parsed_allowed = urllib.parse.urlsplit(entry.strip())
                    if parsed_allowed.scheme and parsed_allowed.netloc:
                        allowed_origins.add(f"{parsed_allowed.scheme}://{parsed_allowed.netloc}".lower())

                origin_ok = False
                if raw_origin:
                    parsed_req = urllib.parse.urlsplit(raw_origin)
                    if parsed_req.scheme and parsed_req.netloc:
                        req_origin = f"{parsed_req.scheme}://{parsed_req.netloc}".lower()
                        origin_ok = req_origin in allowed_origins

                if not (has_csrf_hdr or origin_ok):
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="CSRF verification failed for cookie-authenticated mutation.",
                    )
            token = cookie_token
        else:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication required. Missing Bearer token.",
                headers={"WWW-Authenticate": "Bearer"},
            )
    elif not credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required. Missing Bearer token.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    else:
        token = credentials.credentials
    payload = decode_access_token(token)
    user_id = payload.get("sub")
    session_id = payload.get("session_id")
    token_device_id = payload.get("device_id")

    if not user_id or not session_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed token payload.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Verify device status & token-device binding (Strict Anti-Account Sharing)
    is_web_scope = (
        token_device_id == "web_portal"
        and (not x_device_id or x_device_id == "web_portal")
    )
    if not is_web_scope and x_device_id and token_device_id and x_device_id != token_device_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "detail": "Device binding mismatch detected. To prevent unauthorized account sharing, sessions are strictly bound to 1 registered device.",
                "code": "DEVICE_BINDING_MISMATCH",
            },
        )

    target_device = x_device_id or token_device_id
    from_cache = False
    dev_status: Optional[str] = None

    cached_bundle = await AuthCache.get_auth_bundle(user_id=user_id, session_id=session_id, target_device=target_device)
    if cached_bundle is not None:
        user, session, dev_status = cached_bundle
        from_cache = True
    else:
        user_query = select(User).where(User.id == user_id)
        user_res = await db.execute(user_query)
        user = user_res.scalars().first()

    if not user or (user.account_status or "").upper() != AccountStatus.ACTIVE.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is suspended, disabled, or not found.",
        )

    if not from_cache:
        sess_query = select(UserSession).where(
            and_(UserSession.id == session_id, UserSession.user_id == user.id)
        )
        sess_res = await db.execute(sess_query)
        session = sess_res.scalars().first()

    if not session or (session.session_status or "").upper() != SessionStatus.ACTIVE.value:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has been revoked or expired. Please re-authenticate.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if target_device:
        if not from_cache:
            dev_query = select(UserDevice).where(
                and_(UserDevice.user_id == user.id, UserDevice.device_id == target_device)
            )
            dev_res = await db.execute(dev_query)
            dev = dev_res.scalars().first()
            dev_status = (dev.device_status or "").upper() if dev else DeviceStatus.ACTIVE.value
        if dev_status == DeviceStatus.REVOKED.value:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Device has been revoked. Account sharing is strictly prohibited.",
            )

    # Throttled update of session last_seen_at (only update if > 5 minutes ago)
    now = utc_now()
    last_seen = ensure_utc(session.last_seen_at) or now
    stale_last_seen = (now - last_seen).total_seconds() > 300
    if stale_last_seen:
        if from_cache:
            await db.execute(update(UserSession).where(UserSession.id == session.id).values(last_seen_at=now))
            await db.commit()
            session.last_seen_at = now
        else:
            session.last_seen_at = now
            await db.commit()

    if not from_cache or stale_last_seen:
        await AuthCache.set_auth_bundle(user=user, session=session, target_device=target_device, device_status=dev_status)

    if request is not None:
        request.state.fastac_user_session = (user, session)
    return user, session


async def get_current_user_and_session(
    request: Request,
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
    db: AsyncSession = Depends(get_db),
    x_device_id: str = Header(default=None, alias="X-Device-ID"),
) -> Tuple[User, UserSession]:
    """FastAPI dependency returning validated (User, UserSession)."""
    return await resolve_user_and_session(
        credentials=credentials,
        db=db,
        x_device_id=x_device_id,
        request=request,
    )


async def _get_request_subscription_and_plan(
    request: Optional[Request],
    user: User,
    db: AsyncSession,
) -> Tuple[Subscription, Plan]:
    """Coalesces repeated Subscription/Plan lookups within the same HTTP request."""
    if request is not None:
        cached = getattr(request.state, "fastac_sub_plan", None)
        cached_uid = getattr(request.state, "fastac_sub_user_id", None)
        if cached is not None and cached_uid == user.id:
            return cached
    sub, plan = await SubscriptionService.get_or_create_user_subscription(db, user.id, user=user)
    if request is not None:
        request.state.fastac_sub_plan = (sub, plan)
        request.state.fastac_sub_user_id = user.id
    return sub, plan


async def get_current_user(
    user_and_session: Tuple[User, UserSession] = Depends(get_current_user_and_session)
) -> User:
    """Helper returning just the User object."""
    return user_and_session[0]


def require_feature_entitlement(feature_name: str):
    """
    Factory dependency verifying that the user's active plan explicitly entitles the requested feature.
    If credentials are provided (or in production), strictly validates active plan entitlements.
    Platform administrators (ADMIN) bypass all feature gates with executive access.
    """
    async def _dependency(
        request: Request,
        user: User = Depends(get_current_user),
        db: AsyncSession = Depends(get_db),
    ) -> User:
        # Executive bypass for platform administrators & privileged staff
        user_role = (user.role or "").upper()
        if user_role in PRIVILEGED_ROLES:
            return user

        sub, plan = await _get_request_subscription_and_plan(request, user, db)
        entitlements = json.loads(plan.feature_entitlements) if plan.feature_entitlements else []

        if feature_name not in entitlements:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "detail": f"Feature '{feature_name}' is not included in your current '{plan.name}' plan. Please upgrade to the AutoPilot Pass for full access.",
                    "code": "FEATURE_NOT_ENTITLED",
                    "feature": feature_name,
                    "current_plan": plan.id,
                },
            )
        return user

    return _dependency


def enforce_daily_quota(feature_name: str):
    """
    Factory dependency verifying daily AI request quotas and recording consumption.
    Platform administrators (ADMIN) are exempt from request limits (infinite quota).
    """
    async def _dependency(
        request: Request,
        user: User = Depends(get_current_user),
        db: AsyncSession = Depends(get_db),
    ) -> User:
        user_role = (user.role or "").upper()
        is_admin_role = user_role in PRIVILEGED_ROLES

        today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")

        if not is_admin_role:
            from app.services.platform_settings import get_platform_settings
            from app.services.upstash_service import UpstashRedisService

            sub, plan = await _get_request_subscription_and_plan(request, user, db)
            entitlements = json.loads(plan.feature_entitlements) if plan.feature_entitlements else []
            byok_key = (request.headers.get("x-fastac-api-key") or "").strip()

            if byok_key:
                # Verify 'byok' entitlement strictly BEFORE granting unlimited BYOK quota bypass
                if "byok" not in entitlements:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail={
                            "detail": "Custom API key (BYOK) access is exclusive to the AutoPilot Pass. Please upgrade to use your own keys.",
                            "code": "FEATURE_NOT_ENTITLED",
                            "feature": "byok",
                            "current_plan": plan.id,
                        },
                    )
                # Entitled BYOK requests bypass managed daily quota limits & UsageRecord metering
                return user

            plat_cfg = await get_platform_settings(db)
            global_cap = int(plat_cfg.get("daily_ai_request_global_cap", 0) or 0)
            if global_cap > 0 and UpstashRedisService._is_redis_configured():
                g_count = await UpstashRedisService.incr_with_ttl(f"fa:global_ai:{today_str}", ttl_seconds=86400)
                if g_count is not None and g_count > global_cap:
                    raise HTTPException(
                        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                        headers={"Retry-After": "3600"},
                        detail="Platform daily AI request capacity reached. Please retry after 00:00 UTC or switch to BYOK.",
                    )

            # Sum total requests consumed today
            usage_today = await SubscriptionService.get_usage_today(db, user.id)

            if usage_today >= plan.ai_usage_limit:
                # Calculate seconds remaining until UTC midnight
                now_utc = datetime.now(timezone.utc)
                midnight_utc = (now_utc.replace(hour=0, minute=0, second=0, microsecond=0)).timestamp() + 86400
                retry_after_sec = max(60, int(midnight_utc - now_utc.timestamp()))

                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    headers={"Retry-After": str(retry_after_sec)},
                    detail={
                        "detail": f"Daily AI quota limit of {plan.ai_usage_limit} requests reached for plan '{plan.name}'. Quota resets at 00:00 UTC.",
                        "code": "QUOTA_EXCEEDED",
                        "plan": plan.id,
                        "limit": plan.ai_usage_limit,
                        "retry_after": retry_after_sec,
                    },
                )

        # Atomic usage increment (ON CONFLICT DO UPDATE) prevents lost increments under concurrency
        now_ts = utc_now()
        try:
            bind = db.get_bind()
            dialect_name = bind.dialect.name if bind is not None else ""
        except Exception:
            dialect_name = ""

        if dialect_name == "postgresql":
            from sqlalchemy.dialects.postgresql import insert as dialect_insert
        else:
            from sqlalchemy.dialects.sqlite import insert as dialect_insert

        upsert_stmt = dialect_insert(UsageRecord).values(
            id=generate_uuid(),
            user_id=user.id,
            feature_name=feature_name,
            date=today_str,
            request_count=1,
            last_request_at=now_ts,
        ).on_conflict_do_update(
            index_elements=["user_id", "feature_name", "date"],
            set_={
                "request_count": UsageRecord.request_count + 1,
                "last_request_at": now_ts,
            },
        )
        await db.execute(upsert_stmt)
        await db.commit()
        return user

    return _dependency


async def require_verified_email(
    user: User = Depends(get_current_user),
) -> User:
    """Strictly enforces that the user has verified their email address before accessing AI services."""
    user_role = (user.role or "").upper()
    if user_role in PRIVILEGED_ROLES:
        return user

    if not user.email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "detail": "Email verification required. Please click the confirmation link sent to your inbox before accessing FastAC services.",
                "code": "EMAIL_NOT_VERIFIED",
            },
        )
    return user


async def verify_byok_entitlement(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """Verifies that if client supplies a custom BYOK API key, active plan entitles 'byok'."""
    user_role = (user.role or "").upper()
    if user_role in PRIVILEGED_ROLES:
        return

    api_key = (request.headers.get("x-fastac-api-key") or "").strip()
    if api_key:
        sub, plan = await _get_request_subscription_and_plan(request, user, db)
        entitlements = json.loads(plan.feature_entitlements) if plan.feature_entitlements else []
        if "byok" not in entitlements:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "detail": "Custom API key (BYOK) access is exclusive to the AutoPilot Pass. Please upgrade to use your own keys.",
                    "code": "FEATURE_NOT_ENTITLED",
                    "feature": "byok",
                    "current_plan": plan.id,
                },
            )


async def resolve_authorized_provider(
    request: Request,
    user: User,
    db: AsyncSession,
    provider_override: str | None = None,
    model_override: str | None = None,
    api_key_override: str | None = None,
):
    """
    Resolves the appropriate AIProvider and Model based on the user's active plan.
    - Free Tier users are strictly restricted to free models (e.g. openrouter/free).
    - Core Pass users get managed high-speed AI.
    - AutoPilot Pass users get full managed AI + BYOK custom keys.
    """
    from app.ai.provider_manager import ProviderManager

    sub, plan = await _get_request_subscription_and_plan(request, user, db)

    resolved_provider_override = (
        provider_override if provider_override is not None else request.headers.get("x-fastac-provider")
    )
    resolved_model_override = (
        model_override if model_override is not None else request.headers.get("x-fastac-model")
    )
    raw_api_key = (
        api_key_override if api_key_override is not None else request.headers.get("x-fastac-api-key")
    )
    resolved_api_key_override = (raw_api_key or "").strip() or None

    # Platform administrators & privileged staff get full model access & custom BYOK
    user_role = (user.role or "").upper()
    if user_role in PRIVILEGED_ROLES:
        return ProviderManager.get_provider(
            override=resolved_provider_override,
            model_override=resolved_model_override,
            api_key_override=resolved_api_key_override,
        )

    # If user is on Free plan, strictly enforce zero-cost open models (No Managed Gemini, No BYOK keys)
    if (plan.id or "").upper() in ("FREE", "FREE_TIER"):
        if resolved_api_key_override:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Custom BYOK keys require the AutoPilot Pass. Free Tier uses OpenRouter zero-cost models.",
            )
        from app.core.config import settings
        if settings.ENVIRONMENT == "test" and (resolved_provider_override or "").lower().strip() == "mock":
            return ProviderManager.get_provider(
                override="mock",
                model_override=resolved_model_override,
                api_key_override=None,
            )

        target_provider = (resolved_provider_override or "openrouter").lower().strip()
        if target_provider in ("free", "managed"):
            target_provider = "openrouter"
        if target_provider != "openrouter":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={
                    "detail": f"Provider '{target_provider}' requires a paid plan. Free Tier only supports zero-cost OpenRouter models.",
                    "code": "FEATURE_NOT_ENTITLED",
                    "current_plan": plan.id,
                },
            )

        from app.ai.openrouter_provider import (
            ACTIVE_FREE_MODELS,
            DEFAULT_FREE_MODEL,
            is_free_openrouter_model,
            remap_free_model,
        )

        free_allowlist = set(ACTIVE_FREE_MODELS)
        if resolved_model_override:
            clean_model = remap_free_model(resolved_model_override.strip())
            if clean_model not in free_allowlist and not is_free_openrouter_model(clean_model):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail={
                        "detail": f"Model '{clean_model}' is not available on the Free Tier. Upgrade for premium models.",
                        "code": "FEATURE_NOT_ENTITLED",
                        "current_plan": plan.id,
                    },
                )
            target_model = clean_model
        else:
            target_model = DEFAULT_FREE_MODEL

        return ProviderManager.get_provider(
            override="openrouter",
            model_override=target_model,
            api_key_override=None,
        )

    # For paid passes (PLAN_CORE_PASS, PLAN_AUTOPILOT_PASS), verify BYOK entitlement if custom key provided
    if resolved_api_key_override:
        await verify_byok_entitlement(request=request, user=user, db=db)

    return ProviderManager.get_provider(
        override=resolved_provider_override,
        model_override=resolved_model_override,
        api_key_override=resolved_api_key_override,
    )


async def get_authorized_provider(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """FastAPI dependency resolving the authorized AIProvider from request headers."""
    return await resolve_authorized_provider(request=request, user=user, db=db)
