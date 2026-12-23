"""
FastAC — Subscription, Plan & Payment Schemas
Pydantic V2 schemas for Plan retrieval, Subscription state, Razorpay Orders, and Webhook verification.
"""

from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator
from app.db.base import ensure_utc


class PlanResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    name: str
    description: str
    price: int  # in paise
    currency: str
    billing_interval: str
    device_limit: int
    concurrent_session_limit: int
    ai_usage_limit: int
    feature_entitlements: List[str]
    active: bool


class SubscriptionResponse(BaseModel):
    id: Optional[str] = None
    plan_id: str
    plan_name: str
    billing_provider: str
    status: str
    current_period_start: Optional[datetime] = None
    current_period_end: Optional[datetime] = None
    cancel_at_period_end: bool = False
    device_limit: int
    concurrent_session_limit: int
    ai_usage_limit: int
    usage_today: int
    remaining_quota_today: int
    credit_balance: int = 0
    entitlements: List[str]


class CreateOrderRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    plan_id: str = Field(min_length=2, max_length=32)
    coupon_code: Optional[str] = Field(default=None, max_length=32)


class CreateOrderResponse(BaseModel):
    order_id: str
    amount: int  # in paise
    currency: str
    key_id: str
    plan_id: str
    plan_name: str
    discount_amount: int = 0
    coupon_applied: Optional[str] = None
    resumed: bool = False


class CheckOrderRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    razorpay_order_id: str = Field(pattern=r"^order_[A-Za-z0-9_]{1,94}$")


class VerifyPaymentRequest(CheckOrderRequest):
    razorpay_payment_id: str = Field(pattern=r"^pay_[A-Za-z0-9_]{1,96}$")
    razorpay_signature: str = Field(min_length=1, max_length=128, pattern=r"^[a-zA-Z0-9_]+$")
    plan_id: str = Field(min_length=2, max_length=32)


class VerifyPaymentResponse(BaseModel):
    success: bool
    message: str
    subscription: SubscriptionResponse


class PaymentHistoryItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    provider: str
    provider_order_id: str
    provider_payment_id: Optional[str] = None
    amount: int
    refunded_amount: int = 0
    credit_amount: int = 0
    currency: str
    payment_status: str
    created_at: datetime
    verified_at: Optional[datetime] = None

    @field_validator("created_at", "verified_at")
    @classmethod
    def normalize_time(cls, value):
        return ensure_utc(value)


class WebhookProcessingResult(BaseModel):
    status: str
    event_id: str
    event_type: str
    message: str
