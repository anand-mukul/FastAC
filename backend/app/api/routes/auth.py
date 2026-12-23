"""
FastAC — Authentication Endpoints
Provides registration, Argon2id login, token refresh rotation, email verification, and password recovery.
"""

from datetime import timedelta
from functools import partial
from secrets import compare_digest
from time import time
from typing import Optional
from pydantic import BaseModel, Field
from urllib.parse import urlencode

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.core.config import settings
from app.core.logging import get_logger
from app.core.security import (
    AuthError,
    require_verified_account,
    enforce_scoped_rate_limit,
    hash_password,
    verify_password,
    hash_token,
    generate_secure_token,
    normalize_email,
    resolve_rate_limit_client_id,
    validate_password_strength,
)
from app.db.base import generate_uuid, utc_now
from app.db.session import get_db
from app.models.user import User
from app.models.enums import AccountStatus, AuthProvider, SessionStatus, UserRole
from app.models.session import UserSession
from app.schemas.auth import (
    ForgotPasswordRequest,
    RefreshTokenRequest,
    ResendVerificationRequest,
    ResetPasswordRequest,
    TokenResponse,
    UserLoginRequest,
    GoogleLoginRequest,
    UserRegisterRequest,
    UserResponse,
    VerifyEmailRequest,
    DeviceRegisterRequest,
    UpdateProfileRequest,
    ChangePasswordRequest,
    HandoffCreateResponse,
    HandoffExchangeRequest,
)
from app.services.device_service import DeviceService
from app.services.session_service import SessionService
from app.services.subscription_service import SubscriptionService
from app.services.notification_service import NotificationService
from app.services.handoff_service import HandoffService
from app.services.entitlement_service import get_current_user_and_session, get_current_user

google_logger = get_logger("fastac.auth.google")
router = APIRouter(prefix="/auth", tags=["Authentication"])


def _set_web_auth_cookies(response: Response, access_token: str, refresh_token: str) -> None:
    is_prod = (settings.ENVIRONMENT or "").lower().strip() == "production"
    # A short-lived routing hint only. Keep both credentials scoped to the API.
    response.set_cookie(
        key="fastac_signed_in", value="1", httponly=True, secure=is_prod,
        samesite="lax", path="/", max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )
    response.set_cookie(
        key="fastac_access_token",
        value=access_token,
        httponly=True,
        secure=is_prod,
        samesite="lax",
        path="/api",
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
    )
    response.set_cookie(
        key="fastac_refresh_token",
        value=refresh_token,
        httponly=True,
        secure=is_prod,
        samesite="lax",
        path="/api/auth",
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
    )


def _clear_web_auth_cookies(response: Response) -> None:
    is_prod = (settings.ENVIRONMENT or "").lower().strip() == "production"
    response.delete_cookie(key="fastac_signed_in", path="/", secure=is_prod, samesite="lax")
    response.delete_cookie(key="fastac_access_token", path="/api", secure=is_prod, samesite="lax")
    response.delete_cookie(key="fastac_refresh_token", path="/api/auth", secure=is_prod, samesite="lax")


def _delivery_error() -> AuthError:
    return AuthError(
        status.HTTP_503_SERVICE_UNAVAILABLE, "EMAIL_DELIVERY_FAILED",
        "Email delivery is unavailable. Please request another email in a few minutes.",
    )


async def _issue_email_token(db: AsyncSession, user: User, *, reset: bool) -> None:
    """Persist only the hash. Restore the previous link if delivery fails."""
    token = generate_secure_token(32)
    digest = hash_token(token)
    if reset:
        hash_col, expires_col = User.reset_token_hash, User.reset_expires_at
        ttl = settings.PASSWORD_RESET_TOKEN_EXPIRE_HOURS
        send = NotificationService.send_password_reset_email
    else:
        hash_col, expires_col = User.verification_token_hash, User.verification_expires_at
        ttl = settings.EMAIL_VERIFICATION_TOKEN_EXPIRE_HOURS
        send = NotificationService.send_verification_email

    old_hash = getattr(user, hash_col.key)
    old_expiry = getattr(user, expires_col.key)
    uid, email = user.id, user.email
    statement = update(User).where(
        User.id == uid, User.account_status == AccountStatus.ACTIVE.value, hash_col == old_hash
    )
    if not reset:
        statement = statement.where(User.email_verified.is_(False))
    result = await db.execute(statement.values({
        hash_col: digest, expires_col: utc_now() + timedelta(hours=ttl),
    }))
    await db.commit()
    if result.rowcount != 1:
        return  # A concurrent request superseded this one.
    try:
        delivered = await send(email, token)
    except Exception:
        # Never attach SMTP exception text, which may contain auth secrets.
        delivered = False
    if not delivered:
        await db.execute(
            update(User).where(User.id == uid, hash_col == digest)
            .values({hash_col: old_hash, expires_col: old_expiry})
        )
        await db.commit()
        raise _delivery_error()


@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
async def register_user(
    payload: UserRegisterRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Registers a new user account with Argon2id password hashing and sends verification token."""
    await enforce_scoped_rate_limit("auth_register_ip", resolve_rate_limit_client_id(request), limit=5, window_seconds=60)
    from app.services.platform_settings import get_platform_settings

    plat_cfg = await get_platform_settings(db)
    if not plat_cfg.get("allow_new_registrations", True):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="New user registrations are temporarily disabled by platform administrators.",
        )

    email = normalize_email(payload.email)

    valid_pwd, reason = validate_password_strength(payload.password)
    if not valid_pwd:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=reason)

    # Return the same public shape on duplicate signup. Never return the
    # existing user's profile, change their credentials or trigger a login.
    name = payload.display_name.strip() or "Developer"
    receipt = UserResponse(
        id=generate_uuid(), email=email, display_name=name, email_verified=False, created_at=utc_now(),
    )
    pwd_hash = await run_in_threadpool(hash_password, payload.password)
    if await db.scalar(select(User.id).where(User.email == email)):
        return receipt

    user = User(
        id=receipt.id,
        created_at=receipt.created_at,
        email=email,
        password_hash=pwd_hash,
        display_name=name,
        email_verified=False,
        auth_provider=AuthProvider.LOCAL.value,
        role=UserRole.USER.value,
        account_status=AccountStatus.ACTIVE.value,
    )
    db.add(user)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        if await db.scalar(select(User.id).where(User.email == email)):
            return receipt
        raise
    await db.refresh(user)

    await SubscriptionService.get_or_create_user_subscription(db, user.id)

    await _issue_email_token(db, user, reset=False)

    return receipt


@router.post("/login", response_model=TokenResponse)
async def login_user(
    payload: UserLoginRequest,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    x_forwarded_for: Optional[str] = Header(default=None),
):
    """
    Authenticates user, registers device installation, creates active session enforcing concurrent limits,
    and returns JWT access token + rotating refresh token.
    """
    email = normalize_email(payload.email)
    client_ip = resolve_rate_limit_client_id(request)
    email_bucket = hash_token(email)[:16]
    await enforce_scoped_rate_limit("auth_login_ip", client_ip, limit=60, window_seconds=60)
    await enforce_scoped_rate_limit("auth_login_email", email_bucket, limit=5, window_seconds=60, apply_test_multiplier=False)

    query = select(User).where(User.email == email).with_for_update()
    result = await db.execute(query)
    user = result.scalars().first()

    # Generic error message to prevent account enumeration
    if not user or not user.password_hash or not await run_in_threadpool(verify_password, payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if (user.account_status or "").upper() != AccountStatus.ACTIVE.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is disabled or suspended.",
        )

    require_verified_account(user.email_verified)

    device_id = payload.device_id or generate_secure_token(16)
    dev_request = DeviceRegisterRequest(
        device_id=device_id,
        device_name=payload.device_name or "Chrome Extension",
        browser_name=payload.browser_name or "Chrome",
        browser_version=payload.browser_version,
        extension_version=payload.extension_version or "1.0.0",
    )
    deferred_actions = []
    await DeviceService.register_device(
        db, user, dev_request, commit=False,
        public_key=request.headers.get("x-install-key"),
        replace_oldest=payload.replace_oldest,
        deferred_actions=deferred_actions,
    )

    ip_hash = hash_token(client_ip)[:16]
    user_agent = request.headers.get("user-agent", "")

    session, access_token, raw_refresh_token = await SessionService.create_session(
        db=db,
        user=user,
        device_id=device_id,
        ip_hash=ip_hash,
        user_agent=user_agent,
        commit=False,
    )

    user.last_login_at = utc_now()
    await db.commit()
    await DeviceService.run_post_commit_actions(deferred_actions, background_tasks)

    if device_id == "web_portal":
        _set_web_auth_cookies(response, access_token, raw_refresh_token)

    return TokenResponse(
        access_token=access_token,
        refresh_token=raw_refresh_token,
        token_type="bearer",
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=UserResponse.model_validate(user),
    )


def _google_client_id() -> str | None:
    client_id = (settings.GOOGLE_CLIENT_ID or "").strip()
    if settings.ENVIRONMENT == "test":
        return client_id or "mock_client_id.apps.googleusercontent.com"
    if not client_id.endswith(".apps.googleusercontent.com") or not client_id.partition("-")[0].isdigit():
        return None
    return client_id


@router.get("/google/config")
async def google_config(request: Request, response: Response):
    """Bind the GIS callback to this browser. Only the public web ID leaves the server."""
    response.headers["Cache-Control"] = "private, no-store"
    client_id = _google_client_id()
    if not client_id:
        return {"client_id": None}
    # Keep concurrent sign-in tabs usable. The cookie is cleared on success.
    challenge = request.cookies.get("gsi_challenge") or generate_secure_token(32)
    response.set_cookie(
        "gsi_challenge", challenge, httponly=True, samesite="lax",
        secure=settings.ENVIRONMENT == "production", path="/api/auth/google", max_age=600,
    )
    return {"client_id": client_id, "nonce": hash_token(challenge)}


def _verify_google_token(token: str, client_id: str):
    from google.auth.exceptions import TransportError
    from google.oauth2 import id_token
    from google.auth.transport.requests import Request as GoogleRequest
    from requests import Session

    try:
        with Session() as session:
            fetch = partial(GoogleRequest(session=session), timeout=5)
            # GIS can issue a credential a few seconds ahead of this server.
            claims = id_token.verify_oauth2_token(
                token, fetch, audience=client_id, clock_skew_in_seconds=10,
            )
    except TransportError:
        google_logger.warning("Google signing certificates unavailable")
        raise AuthError(503, "GOOGLE_UNAVAILABLE", "Google sign-in is temporarily unavailable. Try again.") from None

    # The SDK applies skew to both timestamps. Keep expiration strict.
    now = time()
    if claims["exp"] <= now:
        raise ValueError("Expired Google credential")
    if claims["iat"] > now:
        google_logger.info("Accepted Google credential within clock tolerance")
    return claims


async def google_identity(request, token_str, web):
    token_str = token_str.strip()
    google_client_id = _google_client_id()
    if not google_client_id:
        raise HTTPException(status_code=503, detail="Google sign-in is unavailable.")
    await enforce_scoped_rate_limit("auth_google_ip", resolve_rate_limit_client_id(request), limit=10, window_seconds=60)
    challenge = request.cookies.get("gsi_challenge")
    if web and not challenge:
        raise AuthError(401, "GOOGLE_CHALLENGE_EXPIRED", "Google sign-in expired. Please try again.")

    try:
        if settings.ENVIRONMENT == "test":
            from jose import jwt
            idinfo = jwt.decode(token_str, "secret", algorithms=["HS256"],
                                options={"verify_signature": True, "verify_aud": False})
        else:
            idinfo = await run_in_threadpool(_verify_google_token, token_str, google_client_id)
    except HTTPException:
        raise
    except Exception as exc:
        # SDK exception text can contain the entire ID token.
        google_logger.warning("Google credential rejected (%s)", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Google ID token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from None

    if web and not compare_digest(str(idinfo.get("nonce", "")), hash_token(challenge)):
        raise AuthError(401, "GOOGLE_CHALLENGE_EXPIRED", "Google sign-in expired. Please try again.")

    raw_email = idinfo.get("email")
    if not raw_email or idinfo.get("email_verified") is not True:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google account email must be verified.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    email = normalize_email(raw_email)
    google_sub = idinfo.get("sub")
    if not isinstance(google_sub, str) or not google_sub or len(google_sub) > 100:
        raise HTTPException(status_code=401, detail="Invalid Google identity.")
    return idinfo, email, google_sub


class LinkGoogle(BaseModel):
    password: str = Field(min_length=1, max_length=128)
    id_token: str = Field(min_length=1, max_length=16384)


@router.get("/google/status")
async def google_status(user=Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    return {"linked": bool(await db.scalar(select(User.google_id).where(User.id == user.id)))}


@router.post("/google/link")
async def link_google(payload: LinkGoogle, request: Request, response: Response,
                      context=Depends(get_current_user_and_session), db: AsyncSession = Depends(get_db)):
    user, session = context
    if session.device_id != "web_portal":
        raise HTTPException(403, "Link Google in your web dashboard.")
    await enforce_scoped_rate_limit("link_google", user.id, limit=5, window_seconds=900)
    _, email, subject = await google_identity(request, payload.id_token, True)
    account = await db.scalar(select(User).where(User.id == user.id).with_for_update()
                              .execution_options(populate_existing=True))
    if account.email != email or not account.password_hash or not await run_in_threadpool(
            verify_password, payload.password, account.password_hash):
        raise HTTPException(403, "Check your password and use the same verified email address.")
    if account.google_id and account.google_id != subject:
        raise HTTPException(409, "Another Google identity is already linked.")
    account.google_id = subject
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "This identity is already linked.") from None
    response.delete_cookie("gsi_challenge", path="/api/auth/google")
    from app.services.notification_service import NotificationService
    await NotificationService.send_security_alert(email, "Google linked", "Google sign-in was added to FastAC.")
    return {"linked": True}


class Approval(BaseModel):
    token: str = Field(min_length=40, max_length=64)


@router.post("/approve-device")
async def approve_device(payload: Approval, db: AsyncSession = Depends(get_db)):
    from app.models.access import Installation
    from app.services.access import digest
    result = await db.execute(update(Installation).where(
        Installation.approval_hash == digest(payload.token.encode()), Installation.expires > utc_now()
    ).values(approved=True, approval_hash=None, expires=None))
    if result.rowcount != 1:
        raise HTTPException(400, "Approval expired or already used. Try signing in again.")
    await db.commit()
    return {"success": True}


@router.post("/google", response_model=TokenResponse)
async def login_with_google(
    payload: GoogleLoginRequest,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    x_forwarded_for: Optional[str] = Header(default=None),
):
    """
    Authenticates or provisions a user using Google OAuth ID token,
    registers device (Layer 1), starts session (Layer 2), and returns JWT access + refresh tokens.
    """
    web = payload.device_id == "web_portal"
    idinfo, email, google_sub = await google_identity(request, payload.id_token, web)
    display_name = idinfo.get("name") or idinfo.get("given_name") or email.split("@")[0]
    # Only Google-managed Gmail and Workspace addresses establish
    # current mailbox ownership. Third-party addresses use our email loop.
    authoritative = email.endswith("@gmail.com") or bool(idinfo.get("hd"))

    matches = (await db.scalars(
        select(User).where((User.email == email) | (User.google_id == google_sub)).with_for_update()
    )).all()
    if matches:
        user = matches[0]
        if len(matches) != 1 or user.google_id != google_sub or user.email != email:
            raise AuthError(403, "ACCOUNT_LINK_REQUIRED", "Use your existing sign-in method. To add Google, open Dashboard → Security.")
    else:
        from app.services.platform_settings import get_platform_settings
        if not (await get_platform_settings(db)).get("allow_new_registrations", True):
            raise HTTPException(status_code=403, detail="New registrations are temporarily disabled.")
        user = User(
            email=email, password_hash=None, display_name=display_name[:100],
            auth_provider=AuthProvider.GOOGLE.value, google_id=google_sub,
            email_verified=authoritative, role=UserRole.USER.value,
            account_status=AccountStatus.ACTIVE.value,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
        await SubscriptionService.get_or_create_user_subscription(db, user.id)
        if not authoritative:
            await _issue_email_token(db, user, reset=False)

    if user.account_status != AccountStatus.ACTIVE.value:
        raise HTTPException(status_code=403, detail="Account is disabled or suspended.")
    require_verified_account(user.email_verified)

    device_id = payload.device_id or generate_secure_token(16)
    dev_request = DeviceRegisterRequest(
        device_id=device_id,
        device_name=payload.device_name or "Chrome Extension",
        browser_name=payload.browser_name or "Chrome",
        browser_version=payload.browser_version,
        extension_version=payload.extension_version or "1.0.0",
    )
    deferred_actions = []
    await DeviceService.register_device(
        db, user, dev_request, commit=False,
        public_key=request.headers.get("x-install-key"),
        replace_oldest=payload.replace_oldest,
        deferred_actions=deferred_actions,
    )

    client_ip = resolve_rate_limit_client_id(request)
    ip_hash = hash_token(client_ip)[:16]
    user_agent = request.headers.get("user-agent", "")

    session, access_token, raw_refresh_token = await SessionService.create_session(
        db=db,
        user=user,
        device_id=device_id,
        ip_hash=ip_hash,
        user_agent=user_agent,
        commit=False,
    )

    user.last_login_at = utc_now()
    await db.commit()
    await DeviceService.run_post_commit_actions(deferred_actions, background_tasks)

    if web:
        response.delete_cookie("gsi_challenge", path="/api/auth/google")
        _set_web_auth_cookies(response, access_token, raw_refresh_token)

    return TokenResponse(
        access_token=access_token,
        refresh_token=raw_refresh_token,
        token_type="bearer",
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=UserResponse.model_validate(user),
    )


@router.post("/refresh", response_model=TokenResponse)
async def refresh_access_token(
    payload: RefreshTokenRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    x_forwarded_for: Optional[str] = Header(default=None),
):
    """
    Rotates refresh token and issues new access token.
    Detects refresh token reuse and immediately invalidates compromised sessions.
    """
    raw_refresh = (payload.refresh_token or request.cookies.get("fastac_refresh_token") or "").strip()
    if not raw_refresh:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid refresh token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    # Anonymous page loads carry no credentials and cannot rotate a session.
    client_ip = resolve_rate_limit_client_id(request)
    await enforce_scoped_rate_limit("auth_refresh_ip", client_ip, limit=20, window_seconds=60)
    ip_hash = hash_token(client_ip)[:16]
    eff_device = payload.device_id or request.headers.get("x-device-id")
    new_access_token, new_refresh_token, user = await SessionService.rotate_refresh_token(
        db=db,
        old_raw_refresh_token=raw_refresh,
        device_id=eff_device,
        ip_hash=ip_hash,
    )

    if eff_device == "web_portal" or (not eff_device and not payload.refresh_token):
        _set_web_auth_cookies(response, new_access_token, new_refresh_token)

    return TokenResponse(
        access_token=new_access_token,
        refresh_token=new_refresh_token,
        token_type="bearer",
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=UserResponse.model_validate(user),
    )


@router.post("/logout", status_code=status.HTTP_200_OK)
async def logout_current_session(
    response: Response,
    user_and_session=Depends(get_current_user_and_session),
    db: AsyncSession = Depends(get_db),
):
    """Logs out from the current device session by revoking its session token."""
    user, session = user_and_session
    await SessionService.terminate_session(db, user.id, session.id)
    _clear_web_auth_cookies(response)
    return {"success": True, "message": "Logged out successfully from current device."}


@router.post("/logout-all", status_code=status.HTTP_200_OK)
async def logout_all_sessions(
    response: Response,
    user_and_session=Depends(get_current_user_and_session),
    db: AsyncSession = Depends(get_db),
):
    """Terminates all active sessions across all devices for the authenticated user."""
    user, _ = user_and_session
    count = await SessionService.terminate_all_sessions(db, user.id)
    _clear_web_auth_cookies(response)
    return {"success": True, "message": f"Terminated {count} active session(s)."}


@router.post("/verify-email", status_code=status.HTTP_200_OK)
async def verify_email_token(
    payload: VerifyEmailRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Verifies user email using single-use verification token."""
    await enforce_scoped_rate_limit("auth_verify_ip", resolve_rate_limit_client_id(request), limit=10, window_seconds=60)
    now = utc_now()
    token_hash = hash_token(payload.token.strip())

    uid = await db.scalar(
        update(User)
        .where(
            User.verification_token_hash == token_hash,
            User.verification_expires_at > now,
            User.email_verified.is_(False),
            User.account_status == AccountStatus.ACTIVE.value,
        )
        .values(email_verified=True, verification_token_hash=None, verification_expires_at=None)
        .returning(User.id)
    )
    if not uid:
        raise AuthError(400, "INVALID_VERIFICATION_TOKEN", "Invalid or expired verification token.")

    # This commits the verification and revocation together, then invalidates
    # the profile cache. A session created before rollout cannot be resurrected.
    await SessionService.terminate_all_sessions(db, uid)
    return {"success": True, "message": "Email verified successfully."}


@router.get("/verify-email")
async def verify_email_via_link(token: str = Query(..., min_length=1, max_length=256)):
    """Old emails open the confirmation screen. GET never consumes a token."""
    return RedirectResponse(
        url=f"{settings.FRONTEND_URL.rstrip('/')}/verify-email#{urlencode({'token': token})}",
        status_code=status.HTTP_303_SEE_OTHER,
    )


@router.post("/resend-verification", status_code=status.HTTP_200_OK)
async def resend_verification_email(
    payload: ResendVerificationRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Generates a new verification token and dispatches email notification."""
    email = normalize_email(payload.email)
    await enforce_scoped_rate_limit("auth_resend_ip", resolve_rate_limit_client_id(request), limit=5, window_seconds=60)
    await enforce_scoped_rate_limit("auth_resend_email", hash_token(email)[:16], limit=3, window_seconds=900, apply_test_multiplier=False)
    query = select(User).where(User.email == email)
    result = await db.execute(query)
    user = result.scalars().first()

    if user and not user.email_verified and user.account_status == AccountStatus.ACTIVE.value:
        await _issue_email_token(db, user, reset=False)
    return {"success": True, "message": "If the account needs verification, check your inbox."}


@router.post("/forgot-password", status_code=status.HTTP_200_OK)
async def forgot_password_request(
    payload: ForgotPasswordRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Initiates single-use password reset flow without revealing account existence."""
    email = normalize_email(payload.email)
    await enforce_scoped_rate_limit("auth_forgot_ip", resolve_rate_limit_client_id(request), limit=5, window_seconds=60)
    await enforce_scoped_rate_limit("auth_forgot_email", hash_token(email)[:16], limit=3, window_seconds=900, apply_test_multiplier=False)
    query = select(User).where(User.email == email)
    result = await db.execute(query)
    user = result.scalars().first()

    # Recovery may replace a password, never create a new sign-in method.
    if user and user.password_hash and (user.account_status or "").upper() == AccountStatus.ACTIVE.value:
        await _issue_email_token(db, user, reset=True)
    return {"success": True, "message": "If the account is eligible, check your inbox for reset instructions."}


@router.post("/reset-password", status_code=status.HTTP_200_OK)
async def reset_password_with_token(
    payload: ResetPasswordRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """Resets user password given a valid, non-expired reset token."""
    await enforce_scoped_rate_limit("auth_reset_ip", resolve_rate_limit_client_id(request), limit=10, window_seconds=60)
    token_hash = hash_token(payload.token.strip())

    valid_pwd, reason = validate_password_strength(payload.new_password)
    if not valid_pwd:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=reason)

    pwd_hash = await run_in_threadpool(hash_password, payload.new_password)
    uid = await db.scalar(
        update(User)
        .where(
            User.password_hash.is_not(None),
            User.reset_token_hash == token_hash,
            User.reset_expires_at > utc_now(),
            User.account_status == AccountStatus.ACTIVE.value,
        )
        .values(password_hash=pwd_hash, reset_token_hash=None, reset_expires_at=None)
        .returning(User.id)
    )
    if not uid:
        raise AuthError(400, "INVALID_RESET_TOKEN", "Invalid or expired reset token.")
    await SessionService.terminate_all_sessions(db, uid)
    _clear_web_auth_cookies(response)
    return {"success": True, "message": "Password reset successfully. Please log in with your new credentials."}


@router.get("/me", response_model=UserResponse)
async def get_my_profile(user: User = Depends(get_current_user)):
    """Returns the authenticated user's profile details."""
    return user


@router.patch("/me", response_model=UserResponse)
async def update_my_profile(
    payload: UpdateProfileRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Updates user display profile name."""
    db_user = (await db.execute(select(User).where(User.id == user.id))).scalars().first()
    if not db_user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    db_user.display_name = payload.display_name.strip()
    await db.commit()
    await db.refresh(db_user)
    from app.services.auth_cache import AuthCache
    await AuthCache.invalidate_user(db_user.id)
    return db_user


@router.post("/change-password", status_code=status.HTTP_200_OK)
async def change_password(
    payload: ChangePasswordRequest,
    response: Response,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Securely updates password when authenticated, requiring current password verification."""
    db_user = (await db.execute(select(User).where(User.id == user.id))).scalars().first()
    if not db_user or not db_user.password_hash or not await run_in_threadpool(verify_password, payload.current_password, db_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )

    valid_pwd, reason = validate_password_strength(payload.new_password)
    if not valid_pwd:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=reason)

    db_user.password_hash = await run_in_threadpool(hash_password, payload.new_password)
    db_user.reset_token_hash = None
    db_user.reset_expires_at = None
    await SessionService.terminate_all_sessions(db, db_user.id)
    _clear_web_auth_cookies(response)
    return {"success": True, "message": "Password changed successfully. Active sessions revoked."}


@router.post("/handoff/create", response_model=HandoffCreateResponse)
async def create_auth_handoff(
    response: Response,
    user_and_session=Depends(get_current_user_and_session),
):
    """
    Issues a 60-second single-use code bound to the active source session.
    The target receives a separate session scoped to the browser or extension.
    """
    user, session = user_and_session
    await enforce_scoped_rate_limit("auth_handoff_create", user.id, limit=20)
    response.headers["Cache-Control"] = "private, no-store"
    code, expires_in = await HandoffService.create_handoff_code(user.id, session.id, ttl_seconds=60)
    return HandoffCreateResponse(handoff_code=code, expires_in=expires_in)


@router.post("/handoff/exchange", response_model=TokenResponse)
async def exchange_auth_handoff(
    payload: HandoffExchangeRequest,
    request: Request,
    response: Response,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    x_forwarded_for: Optional[str] = Header(default=None),
):
    """
    Exchanges a single-use handoff code for web portal or extension credentials.
    Enforces replay protection and immediately consumes the code.
    """
    client_ip = resolve_rate_limit_client_id(request)
    await enforce_scoped_rate_limit("auth_handoff_exchange_ip", client_ip, limit=60, window_seconds=60)
    user_id, source_id = await HandoffService.consume_handoff_code(payload.handoff_code)
    user = await db.scalar(select(User).where(User.id == user_id).with_for_update())
    if not user or user.account_status != AccountStatus.ACTIVE.value:
        raise HTTPException(status_code=403, detail="Account is disabled or suspended.")
    require_verified_account(user.email_verified)

    source_device = await db.scalar(select(UserSession.device_id).where(
        UserSession.user_id == user_id, UserSession.id == source_id,
        UserSession.session_status == SessionStatus.ACTIVE.value, UserSession.expires_at > utc_now(),
    ))
    if not source_device:
        raise HTTPException(status_code=401, detail="Original session is no longer active.")

    web = payload.device_id == "web_portal"
    if (web == (source_device == "web_portal")
            or (not web and (payload.device_id.startswith("web_") or payload.device_id == "admin_web_portal"))):
        raise HTTPException(status_code=400, detail="Invalid handoff destination.")
    deferred_actions = []
    await DeviceService.register_device(
        db, user, DeviceRegisterRequest(
            device_id=payload.device_id, device_name="Web portal" if web else "Chrome Extension"
        ), commit=False, public_key=request.headers.get("x-install-key"),
        replace_oldest=payload.replace_oldest,
        deferred_actions=deferred_actions,
    )
    session, access_token, raw_refresh_token = await SessionService.create_session(
        db=db, user=user, device_id=payload.device_id,
        ip_hash=hash_token(client_ip)[:16], user_agent=request.headers.get("user-agent", ""),
        commit=False,
    )

    user.last_login_at = utc_now()
    await db.commit()
    await DeviceService.run_post_commit_actions(deferred_actions, background_tasks)

    if web:
        _set_web_auth_cookies(response, access_token, raw_refresh_token)

    return TokenResponse(
        access_token=access_token,
        refresh_token=raw_refresh_token,
        token_type="bearer",
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=UserResponse.model_validate(user),
    )



