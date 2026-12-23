"""Short database critical sections for installation, session and quota policy."""
import base64
import hashlib
import secrets
from datetime import timedelta, timezone

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, utils
from fastapi import HTTPException
from sqlalchemy import select

from app.core.config import settings
from app.core.security import AuthError
from app.db.base import ensure_utc, utc_now
from app.models.access import AccessState, Installation
from app.models.device import UserDevice
from app.models.session import UserSession
from app.services.notification_service import NotificationService

IST = timezone(timedelta(hours=5, minutes=30))
CORE = "PLAN_CORE_PASS"
WEB = "web_portal"
FREE_SWAPS_PER_DAY = 2
STRIKE_HOLD_THRESHOLD = 8


def active_swap_count(state, now):
    if not state.swaps_since or now - ensure_utc(state.swaps_since) >= timedelta(hours=24):
        return 0
    return int(state.swaps_count or 0)


def record_swap(state, now):
    if not state.swaps_since or now - ensure_utc(state.swaps_since) >= timedelta(hours=24):
        state.swaps_since = now
        state.swaps_count = 1
    else:
        state.swaps_count = int(state.swaps_count or 0) + 1


def day(now):
    return now.astimezone(IST).date().isoformat()


def digest(value):
    return hashlib.sha256(value).hexdigest()


async def lock_state(db, uid):
    # SQLite acquires its writer lock on insert. PostgreSQL locks this account only.
    if db.get_bind().dialect.name == "postgresql":
        from sqlalchemy.dialects.postgresql import insert
    else:
        from sqlalchemy.dialects.sqlite import insert
    await db.execute(insert(AccessState).values(user_id=uid).on_conflict_do_nothing(index_elements=["user_id"]))
    return await db.scalar(select(AccessState).where(AccessState.user_id == uid)
                           .with_for_update().execution_options(populate_existing=True))


def check_hold(state, now):
    if state.hold_until and ensure_utc(state.hold_until) > now:
        until = ensure_utc(state.hold_until).astimezone(IST)
        raise AuthError(423, "PAUSED", f"Device changes and AI access paused until {until:%d %b %H:%M} IST. "
                                 "Review your devices or contact support.")


async def reject_device(db, state, user, device_id, code, message):
    now = utc_now()
    if not state.strikes_since or now - ensure_utc(state.strikes_since) >= timedelta(minutes=30):
        state.strikes_since, state.strikes, state.last_attempt = now, 0, None
    if state.last_attempt != device_id:
        state.last_attempt = device_id
        state.strikes += 1
    email = user.email
    if state.strikes >= STRIKE_HOLD_THRESHOLD:
        state.hold_until = now + timedelta(hours=2)
        state.strikes = 0
        await db.commit()
        await NotificationService.send_security_alert(email, "Unusual device switching",
            "AI access is paused for two hours. Review devices and change your password if this wasn't you.")
        check_hold(state, now)
    await db.commit()
    raise AuthError(403, code, message)


async def reconcile(db, uid, plan):
    """Caller holds account lock. Preserve the most recently used installations."""
    now = utc_now()
    sessions = (await db.scalars(select(UserSession).where(
        UserSession.user_id == uid, UserSession.session_status == "ACTIVE",
        UserSession.expires_at > now, UserSession.device_id != WEB
    ).order_by(UserSession.last_seen_at.desc(), UserSession.created_at.desc()))).all()
    devices = (await db.scalars(select(UserDevice).where(
        UserDevice.user_id == uid, UserDevice.device_status == "ACTIVE", UserDevice.device_id != WEB
    ).order_by(UserDevice.last_seen_at.desc(), UserDevice.created_at.desc()))).all()
    ranked = {s.device_id: i for i, s in enumerate(sessions)}
    devices = sorted(devices, key=lambda d: ranked.get(d.device_id, len(sessions)))
    keep = {d.device_id for d in devices[:plan.device_limit]}
    for d in devices[plan.device_limit:]:
        d.device_status, d.revoked_at = "REVOKED", now
        await db.execute(Installation.__table__.delete().where(
            Installation.user_id == uid, Installation.device_id == d.device_id))
    seen = set()
    for s in sessions:
        if s.device_id not in keep or s.device_id in seen or len(seen) >= plan.concurrent_session_limit:
            s.session_status, s.revoked_at = "REVOKED", now
        else:
            seen.add(s.device_id)
    await db.flush()


def parse_key(encoded):
    raw = base64.b64decode(encoded, validate=True)
    if len(raw) != 65:
        raise ValueError()
    return ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), raw)


async def approve_installation(db, user, device_id, encoded):
    """Email verification happens before an extension can displace another login."""
    try:
        parse_key(encoded)
    except (ValueError, TypeError):
        raise HTTPException(403, "Update the FastAC extension and sign in again.") from None
    now = utc_now()
    key = await db.get(Installation, (user.id, device_id))
    if key and key.public_key != encoded:
        raise AuthError(403, "DEVICE_KEY_CHANGED", "Installation key changed. Remove the old device in the dashboard first.")
    if key and key.approved:
        return
    if not key:
        key = Installation(user_id=user.id, device_id=device_id, public_key=encoded)
        db.add(key)
    if not key.expires or ensure_utc(key.expires) <= now + timedelta(minutes=13):
        from app.core.security import enforce_scoped_rate_limit
        await enforce_scoped_rate_limit("device_mail", user.id, limit=5, window_seconds=1800)
        token = secrets.token_urlsafe(32)
        key.approval_hash = digest(token.encode())
        key.expires = now + timedelta(minutes=15)
        email = user.email
        await db.commit()
        url = settings.FRONTEND_URL.rstrip("/") + "/approve-device#" + token
        sent = await NotificationService.send_email(email, "Approve a FastAC installation",
            f"Only approve if you just signed in to the FastAC extension. This link expires in 15 minutes.\n"
            f"{url}\nIf this wasn't you, ignore this message and secure your account.")
        if not sent:
            raise HTTPException(503, "Approval email unavailable. Retry in two minutes.")
    raise AuthError(403, "APPROVE", "Approve this installation using the email we sent, then sign in again.")


async def validate_or_auto_approve(db, user, device_id, encoded, require_email_approval=False):
    """Auto-approve low-risk installs and step up to email only past the swap threshold."""
    if require_email_approval:
        await approve_installation(db, user, device_id, encoded)
        return False
    try:
        parse_key(encoded)
    except (ValueError, TypeError):
        raise HTTPException(403, "Update the FastAC extension and sign in again.") from None
    key = await db.get(Installation, (user.id, device_id))
    if key and key.public_key != encoded:
        raise AuthError(403, "DEVICE_KEY_CHANGED", "Installation key changed. Remove the old device in the dashboard first.")
    if key and key.approved:
        return False
    if not key:
        db.add(Installation(user_id=user.id, device_id=device_id, public_key=encoded, approved=True))
    else:
        key.approved = True
        key.approval_hash = None
        key.expires = None
    return True


async def verify_proof(request, db, uid, session):
    device = request.headers.get("x-device-id", "")
    stamp = request.headers.get("x-install-time", "")
    if not device or device != session.device_id or device == WEB:
        raise HTTPException(403, "Use an approved FastAC extension for AI requests.")
    key = await db.get(Installation, (uid, device))
    if not key or not key.approved:
        raise HTTPException(403, "Sign in again to approve this extension installation.")
    try:
        if len(stamp) != 13 or not stamp.isascii() or not stamp.isdecimal() or stamp <= key.last_stamp:
            raise ValueError()
        if abs(utc_now().timestamp() * 1000 - int(stamp)) > 90000:
            raise ValueError()
        raw = base64.b64decode(request.headers.get("x-install-proof", ""), validate=True)
        if len(raw) != 64:
            raise ValueError()
        signature = utils.encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
        msg = "\n".join([stamp, device, request.method, request.url.path,
                         digest(request.headers.get("authorization", "").encode()), digest(await request.body())])
        parse_key(key.public_key).verify(signature, msg.encode(), ec.ECDSA(hashes.SHA256()))
    except (InvalidSignature, ValueError):
        raise HTTPException(403, "Installation proof invalid or expired. Check the device clock and retry.") from None
    key.last_stamp = stamp
