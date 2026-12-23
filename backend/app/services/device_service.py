"""
FastAC — Device Management Service (Layer 1 Device Registration)
Handles registration of client installation UUIDs, enforcing plan limits and handling revocation.
"""

from typing import List
from sqlalchemy import select, and_, func, update
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import HTTPException, status

from app.models.user import User
from app.models.device import UserDevice
from app.models.enums import DeviceStatus
from app.db.base import utc_now, ensure_utc


class DeviceService:
    @classmethod
    async def register_device(
        cls,
        db,
        user,
        data,
        commit=True,
        public_key=None,
        replace_oldest=False,
        deferred_actions=None,
    ):
        from app.models.access import Installation
        from app.models.session import UserSession
        from app.services.access import (
            FREE_SWAPS_PER_DAY,
            WEB,
            active_swap_count,
            check_hold,
            lock_state,
            record_swap,
            reject_device,
            validate_or_auto_approve,
        )
        from app.services.auth_cache import AuthCache
        from app.services.notification_service import NotificationService
        from app.services.subscription_service import SubscriptionService

        device = data.device_id
        if device != WEB and (device.startswith("web_") or device == "admin_web_portal"):
            raise HTTPException(400, "Reserved installation identifier.")
        _, plan = await SubscriptionService.get_or_create_user_subscription(db, user.id, user=user)
        state = await lock_state(db, user.id)
        now = utc_now()
        existing = await db.scalar(select(UserDevice).where(
            UserDevice.user_id == user.id, UserDevice.device_id == device))
        is_new_active = not existing or existing.device_status != "ACTIVE"
        notify_subject = None
        notify_body = None

        if device != WEB:
            check_hold(state, now)
            inst = await db.get(Installation, (user.id, device))
            already_approved = bool(inst and inst.approved and inst.public_key == (public_key or ""))
            swaps_used = active_swap_count(state, now)
            evicted_device = None
            is_swap = False

            if is_new_active:
                active_devices = (await db.scalars(select(UserDevice).where(
                    UserDevice.user_id == user.id,
                    UserDevice.device_status == "ACTIVE",
                    UserDevice.device_id != WEB,
                ).order_by(UserDevice.last_seen_at.asc(), UserDevice.created_at.asc()))).all()
                revoked_exists = await db.scalar(select(UserDevice.id).where(
                    UserDevice.user_id == user.id,
                    UserDevice.device_status == "REVOKED",
                    UserDevice.device_id != WEB,
                ).limit(1))

                if len(active_devices) >= plan.device_limit:
                    if not replace_oldest:
                        await reject_device(
                            db, state, user, device, "DEVICES",
                            "Device limit reached. Switch to this browser to replace your oldest device, or manage devices in Dashboard.",
                        )
                    is_swap = True
                    evicted_device = active_devices[0]
                elif revoked_exists:
                    is_swap = True

            # Step up to email verification only when exceeding free swaps in 24h on an unapproved installation.
            require_email = is_new_active and is_swap and not already_approved and swaps_used >= FREE_SWAPS_PER_DAY
            newly_approved = await validate_or_auto_approve(
                db, user, device, public_key or "", require_email_approval=require_email
            )

            if evicted_device is not None:
                evicted_device.device_status = DeviceStatus.REVOKED.value
                evicted_device.revoked_at = now
                await db.execute(Installation.__table__.delete().where(
                    Installation.user_id == user.id, Installation.device_id == evicted_device.device_id))
                await db.execute(update(UserSession).where(
                    UserSession.user_id == user.id,
                    UserSession.device_id == evicted_device.device_id,
                    UserSession.session_status == "ACTIVE",
                ).values(session_status="REVOKED", revoked_at=now))

            if is_new_active and is_swap and not already_approved:
                record_swap(state, now)

            if newly_approved:
                if evicted_device is not None:
                    notify_subject = "FastAC switched to a new browser"
                    notify_body = (
                        "Your FastAC extension was moved to a new browser and your oldest device was signed out. "
                        "If this wasn't you, remove unknown devices and reset your password."
                    )
                else:
                    notify_subject = "New FastAC browser signed in"
                    notify_body = (
                        "A new Chrome installation signed in to your FastAC account. "
                        "If this wasn't you, remove it in Dashboard → Devices and reset your password."
                    )

        row = existing or UserDevice(user_id=user.id, device_id=device)
        row.device_status, row.revoked_at, row.last_seen_at = "ACTIVE", None, now
        row.device_name = data.device_name or "Chrome Extension"
        row.browser_name = data.browser_name or "Chrome"
        row.browser_version, row.extension_version = data.browser_version, data.extension_version
        db.add(row)
        await db.flush()
        notify_payload = (user.email, notify_subject, notify_body) if notify_subject else None

        if commit:
            await db.commit()
            if notify_payload:
                await AuthCache.invalidate_user(user.id)
                try:
                    await NotificationService.send_security_alert(*notify_payload)
                except Exception:
                    pass
            else:
                await AuthCache.invalidate_device(user.id, device)
        elif deferred_actions is not None:
            deferred_actions.append((user.id, device, bool(notify_payload), notify_payload))
        else:
            await AuthCache.invalidate_user(user.id) if notify_payload else await AuthCache.invalidate_device(user.id, device)
        return row, existing is None

    @classmethod
    async def run_post_commit_actions(cls, deferred_actions, background_tasks=None):
        from app.services.auth_cache import AuthCache
        from app.services.notification_service import NotificationService

        async def _send_safe(email, subject, body):
            try:
                await NotificationService.send_security_alert(email, subject, body)
            except Exception:
                pass

        for user_id, device, invalidate_all, notify_payload in deferred_actions:
            if invalidate_all:
                await AuthCache.invalidate_user(user_id)
            else:
                await AuthCache.invalidate_device(user_id, device)
            if notify_payload:
                if background_tasks is not None:
                    background_tasks.add_task(_send_safe, *notify_payload)
                else:
                    await _send_safe(*notify_payload)

    @classmethod
    async def list_devices(cls, db: AsyncSession, user_id: str) -> List[UserDevice]:
        """Lists all registered devices for the user."""
        query = select(UserDevice).where(UserDevice.user_id == user_id).order_by(UserDevice.last_seen_at.desc())
        result = await db.execute(query)
        return list(result.scalars().all())

    @classmethod
    async def update_device_name(
        cls, db: AsyncSession, user_id: str, device_id: str, new_name: str
    ) -> UserDevice:
        """Allows a user to rename a registered device."""
        query = select(UserDevice).where(
            and_(UserDevice.user_id == user_id, UserDevice.device_id == device_id)
        )
        result = await db.execute(query)
        device = result.scalars().first()
        if not device:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found.")

        device.device_name = new_name
        await db.commit()
        await db.refresh(device)
        return device

    @classmethod
    async def revoke_device(cls, db: AsyncSession, user_id: str, device_id: str) -> None:
        """Revokes a device, preventing it from refreshing sessions until re-registered."""
        query = select(UserDevice).where(
            and_(UserDevice.user_id == user_id, UserDevice.device_id == device_id)
        )
        result = await db.execute(query)
        device = result.scalars().first()
        if not device:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found.")

        from app.models.access import Installation
        from app.models.session import UserSession
        from app.services.access import lock_state
        await lock_state(db, user_id)
        await db.execute(Installation.__table__.delete().where(
            Installation.user_id == user_id, Installation.device_id == device_id))
        await db.execute(update(UserSession).where(
            UserSession.user_id == user_id, UserSession.device_id == device_id,
            UserSession.session_status == "ACTIVE").values(session_status="REVOKED", revoked_at=utc_now()))
        device.device_status = DeviceStatus.REVOKED.value
        device.revoked_at = utc_now()
        await db.commit()
        from app.services.auth_cache import AuthCache
        await AuthCache.invalidate_user(user_id)
