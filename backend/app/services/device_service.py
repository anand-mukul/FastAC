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
    async def register_device(cls, db, user, data, commit=True, public_key=None):
        from app.services.access import (WEB, approve_installation, lock_state, check_hold, reject_device)
        from app.services.subscription_service import SubscriptionService
        from app.services.auth_cache import AuthCache
        from datetime import timedelta
        device = data.device_id
        if device != WEB and (device.startswith("web_") or device == "admin_web_portal"):
            raise HTTPException(400, "Reserved installation identifier.")
        _, plan = await SubscriptionService.get_or_create_user_subscription(db, user.id, user=user)
        state = await lock_state(db, user.id)
        now = utc_now()
        existing = await db.scalar(select(UserDevice).where(
            UserDevice.user_id == user.id, UserDevice.device_id == device))
        if device != WEB:
            check_hold(state, now)
            if not existing or existing.device_status != "ACTIVE":
                count = await db.scalar(select(func.count()).select_from(UserDevice).where(
                    UserDevice.user_id == user.id, UserDevice.device_status == "ACTIVE",
                    UserDevice.device_id != WEB))
                if count >= plan.device_limit:
                    await reject_device(db, state, user, device, "DEVICES",
                        "Device limit reached. Remove an installation in Dashboard → Devices before switching.")
                if state.replacement_after and ensure_utc(state.replacement_after) > now:
                    await reject_device(db, state, user, device, "COOLDOWN",
                        "Only one installation replacement is allowed in 24 hours. Contact support if needed.")
            await approve_installation(db, user, device, public_key or "")
            if not existing or existing.device_status != "ACTIVE":
                revoked = await db.scalar(select(UserDevice.id).where(
                    UserDevice.user_id == user.id, UserDevice.device_status == "REVOKED",
                    UserDevice.device_id != WEB).limit(1))
                if revoked:
                    state.replacement_after = now + timedelta(days=1)
        row = existing or UserDevice(user_id=user.id, device_id=device)
        row.device_status, row.revoked_at, row.last_seen_at = "ACTIVE", None, now
        row.device_name = data.device_name or "Chrome Extension"
        row.browser_name = data.browser_name or "Chrome"
        row.browser_version, row.extension_version = data.browser_version, data.extension_version
        db.add(row)
        await db.flush()
        if commit:
            await db.commit()
        await AuthCache.invalidate_device(user.id, device)
        return row, existing is None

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

