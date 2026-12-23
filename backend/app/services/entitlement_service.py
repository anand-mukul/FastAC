"""
FastAC — Entitlement & Access Control Dependencies (Layer 4)
FastAPI dependency injectors for verifying user auth, device state, feature permissions, and usage quotas.
"""

import json
import urllib.parse
from typing import Optional, Tuple
from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select, and_, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import decode_access_token, require_verified_account
from app.db.base import utc_now, ensure_utc
from app.db.session import get_db
from app.models.user import User
from app.models.device import UserDevice
from app.models.session import UserSession
from app.models.subscription import Plan, Subscription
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

    # Legacy unverified sessions can only sign out. Apply the same policy
    # to cached profiles and to all roles, including administrators.
    if not request or request.url.path not in {"/api/auth/logout", "/api/auth/logout-all"}:
        require_verified_account(user.email_verified)

    if not from_cache:
        sess_query = select(UserSession).where(
            and_(UserSession.id == session_id, UserSession.user_id == user.id)
        )
        sess_res = await db.execute(sess_query)
        session = sess_res.scalars().first()

    if (not session or (session.session_status or "").upper() != SessionStatus.ACTIVE.value
            or ensure_utc(session.expires_at) <= utc_now()):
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
            dev_status = (dev.device_status or "").upper() if dev else DeviceStatus.REVOKED.value
        if dev_status == DeviceStatus.REVOKED.value:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Device has been revoked. Account sharing is strictly prohibited.",
            )

    if not target_device or session.device_id != target_device:
        raise HTTPException(403, "Missing or mismatched device.")
    if target_device != "web_portal":
        await _get_request_subscription_and_plan(request, user, db)
        active = await db.scalar(select(UserSession.id).join(UserDevice, and_(
            UserDevice.device_id == UserSession.device_id, UserDevice.user_id == UserSession.user_id
        )).where(UserSession.id == session.id, UserSession.session_status == "ACTIVE",
                 UserDevice.device_status == "ACTIVE"))
        if not active:
            raise HTTPException(401, "Session ended. Please sign in again.")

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
        # Admins and privileged staff bypass plan limits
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
    async def _dependency(request: Request, user: User = Depends(get_current_user),
                          db: AsyncSession = Depends(get_db)):
        from anyio import CancelScope
        from app.services.access import day
        from app.services.meter import reserve, settle
        from app.services.platform_settings import get_platform_settings
        from app.services.upstash_service import UpstashRedisService

        if (user.role or "").upper() in PRIVILEGED_ROLES:
            request.state.ai_is_free_tier = False
            yield user
            return
        sub, plan = await _get_request_subscription_and_plan(request, user, db)
        request.state.ai_is_free_tier = (plan.id or "").upper() in ("FREE", "FREE_TIER")
        uid, plan_id = user.id, plan.id
        reservation = await reserve(db, request, user, sub, plan)
        completed = False
        try:
            cfg = await get_platform_settings(db)
            cap = int(cfg.get("daily_ai_request_global_cap", 0) or 0)
            if cap and UpstashRedisService._is_redis_configured():
                count = await UpstashRedisService.incr_with_ttl(
                    f"fa:global_ai:{day(utc_now())}", ttl_seconds=86400)
                if count is not None and count > cap:
                    raise HTTPException(503, "Platform capacity reached. Retry after midnight IST.")
            yield user
            completed = not getattr(request.state, "ai_failed", False)
        finally:
            with CancelScope(shield=True):
                await db.rollback()
                await settle(uid, plan_id, feature_name, reservation, completed)
    return _dependency


async def require_verified_email(
    user: User = Depends(get_current_user),
) -> User:
    require_verified_account(user.email_verified)
    return user


async def resolve_authorized_provider(
    request: Request,
    user: User,
    db: AsyncSession,
    provider_override: str | None = None,
    model_override: str | None = None,
):
    from app.ai.provider_manager import ProviderManager
    from app.services.platform_settings import get_ai_routing_config

    sub, plan = await _get_request_subscription_and_plan(request, user, db)
    is_admin = (user.role or "").upper() in PRIVILEGED_ROLES
    request.state.ai_is_free_tier = (not is_admin) and (plan.id or "").upper() in ("FREE", "FREE_TIER")

    if is_admin and (provider_override or model_override):
        return ProviderManager.get_provider(override=provider_override, model_override=model_override)

    if settings.ENVIRONMENT == "test":
        req_prov = (request.headers.get("x-fastac-provider") or "").lower().strip()
        if req_prov == "mock":
            return ProviderManager.get_provider(override="mock", model_override=model_override)

    routing_cfg = await get_ai_routing_config(db)
    priority = routing_cfg.get("priority") or ["deepseek"]
    providers_cfg = routing_cfg.get("providers") or {}
    first = next(
        (pid for pid in priority if providers_cfg.get(pid, {}).get("enabled", True) and ProviderManager.is_provider_configured(pid)),
        "deepseek",
    )
    model = providers_cfg.get(first, {}).get("standard_model")
    return ProviderManager.get_provider(override=first, model_override=model)


async def get_authorized_provider(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await resolve_authorized_provider(request=request, user=user, db=db)
