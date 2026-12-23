"""Account-scoped policy state, separate from credentials and subscriptions."""
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base, generate_uuid, utc_now


class AccessState(Base):
    __tablename__ = "access_state"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    core_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    core_used: Mapped[int] = mapped_column(default=0)
    auto_start: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    auto_used: Mapped[int] = mapped_column(default=0)
    lease: Mapped[str | None] = mapped_column(String(36))
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    replacement_after: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    swaps_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    swaps_count: Mapped[int] = mapped_column(default=0)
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


class CreditLedger(Base):
    __tablename__ = "credit_ledger"
    __table_args__ = (CheckConstraint("delta != 0", name="ck_credit_ledger_delta_nonzero"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=generate_uuid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    delta: Mapped[int] = mapped_column(Integer, nullable=False)
    entry_type: Mapped[str] = mapped_column(String(24), nullable=False)
    payment_id: Mapped[str | None] = mapped_column(ForeignKey("payments.id", ondelete="SET NULL"), index=True)
    idempotency_key: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    note: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)
