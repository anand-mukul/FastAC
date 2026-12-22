"""Account-scoped policy state, separate from credentials and subscriptions."""
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


class AccessState(Base):
    __tablename__ = "access_state"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    core_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    core_used: Mapped[int] = mapped_column(default=0)
    lease: Mapped[str | None] = mapped_column(String(36))
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    replacement_after: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    strikes_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    strikes: Mapped[int] = mapped_column(default=0)
    last_attempt: Mapped[str | None] = mapped_column(String(64))
    hold_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    claim_id: Mapped[str | None] = mapped_column(String(32), unique=True)
    reward: Mapped[str | None] = mapped_column(String(32), unique=True)
    reward_order: Mapped[str | None] = mapped_column(String(100))


class Installation(Base):
    __tablename__ = "installation_keys"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    device_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    public_key: Mapped[str] = mapped_column(String(128))
    approval_hash: Mapped[str | None] = mapped_column(String(64), unique=True)
    expires: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    approved: Mapped[bool] = mapped_column(default=False)
    last_stamp: Mapped[str] = mapped_column(String(16), default="")
