"""
FastAC — Razorpay Payment & Webhook Integration Service
Enforces server-calculated pricing, HMAC SHA-256 signature verification, and idempotent webhook processing.
"""

import asyncio
import hmac
import hashlib
import json
import uuid
from datetime import datetime
from typing import List, Optional
from sqlalchemy import select, and_, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import HTTPException, status

from app.core.config import settings
from app.core.logging import get_logger, format_exception_detail
from app.db.base import utc_now

logger = get_logger("fastac.payments")
from app.models.user import User
from app.models.subscription import Subscription, Payment, WebhookEvent, PromoCode, PromoRedemption
from app.models.enums import PaymentStatus, WebhookProcessingStatus, SubscriptionStatus
from app.schemas.payment import (
    CreateOrderResponse,
    SubscriptionResponse,
    WebhookProcessingResult,
)
from app.services.subscription_service import SubscriptionService
from app.services.promo_service import PromoService


class PaymentService:
    @classmethod
    def calculate_signature(cls, order_id: str, payment_id: str, secret: str) -> str:
        """Computes Razorpay checkout HMAC SHA256 signature."""
        msg = f"{order_id}|{payment_id}".encode("utf-8")
        return hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()

    @classmethod
    def calculate_webhook_signature(cls, body: bytes, secret: str) -> str:
        """Computes Razorpay webhook HMAC SHA256 signature."""
        return hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()

    @classmethod
    async def create_order(
        cls, db: AsyncSession, user: User, plan_id: str, coupon_code: Optional[str] = None
    ) -> CreateOrderResponse:
        """
        Creates a Razorpay Order based strictly on server-side plan pricing.
        Rejects client-supplied prices entirely. Supports promotional discount coupons.
        """
        from app.services.promo_service import PromoService

        plan = await SubscriptionService.get_plan_by_id(db, plan_id)
        if not plan or not plan.active:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid or inactive plan '{plan_id}'.",
            )

        if plan.price <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot create a payment order for a free plan.",
            )

        # Calculate pricing with coupon if provided
        final_price = plan.price
        discount_paise = 0
        applied_code = None
        if coupon_code:
            promo_model = await PromoService.get_promo_model(db, coupon_code)
            validation = PromoService.validate_code(coupon_code, plan.price, promo_model=promo_model, target_plan_id=plan.id)
            discount_paise = validation["discount_paise"]
            final_price = validation["final_price"]
            applied_code = validation["code"]
            if validation.get("is_free") or final_price <= 0:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Promo code '{applied_code}' grants a 100% free pass. Redeem it directly without Razorpay checkout.",
                )
            # Razorpay strictly requires order amount >= 100 paise (₹1 INR)
            if 0 < final_price < 100:
                final_price = 100
                discount_paise = max(0, plan.price - final_price)

        # Generate order identifier (fail-closed in production; test mock order allowed only in non-production)
        is_prod = (settings.ENVIRONMENT or "").lower().strip() == "production"
        has_live_rzp = settings.ENVIRONMENT != "test" and settings.is_razorpay_configured
        if is_prod and not has_live_rzp:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Payment gateway credentials are not configured for production.",
            )

        order_id = f"order_{uuid.uuid4().hex[:14]}"
        if has_live_rzp:
            try:
                import razorpay
                client = razorpay.Client(auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET))
                order_payload = {
                    "amount": final_price,
                    "currency": (plan.currency or "INR").upper(),
                    "receipt": f"rcpt_{user.id[:8]}_{int(datetime.now().timestamp())}",
                    "payment_capture": True,
                    "notes": {"user_id": user.id, "plan_id": plan.id, "coupon": applied_code or ""},
                }
                rzp_order = await asyncio.wait_for(
                    asyncio.to_thread(client.order.create, data=order_payload),
                    timeout=15.0,
                )
                order_id = rzp_order["id"]
            except Exception as e:
                if is_prod:
                    logger.error("Live Razorpay order creation failed in production: %s", format_exception_detail(e))
                    raise HTTPException(
                        status_code=status.HTTP_502_BAD_GATEWAY,
                        detail="Payment gateway unavailable while creating checkout order. Please retry.",
                    )
                logger.warning("Live Razorpay order creation fallback to test mode: %s", format_exception_detail(e))

        # Record payment order in database
        payment_record = Payment(
            user_id=user.id,
            plan_id=plan.id,
            provider="razorpay",
            provider_order_id=order_id,
            amount=final_price,
            currency=plan.currency,
            payment_status=PaymentStatus.CREATED.value,
            coupon_code=applied_code,
            discount_amount=discount_paise,
        )
        db.add(payment_record)
        await db.commit()

        return CreateOrderResponse(
            order_id=order_id,
            amount=final_price,
            currency=plan.currency,
            key_id=settings.RAZORPAY_KEY_ID,
            plan_id=plan.id,
            plan_name=plan.name,
            discount_amount=discount_paise,
            coupon_applied=applied_code,
        )

    @classmethod
    async def _record_coupon_redemption_once(cls, db: AsyncSession, payment: Payment) -> None:
        """Atomically claims a promotional coupon slot & records PromoRedemption once per user."""
        if not payment.coupon_code:
            return
        promo = (await db.execute(select(PromoCode).where(PromoCode.code == payment.coupon_code))).scalars().first()
        if not promo:
            return
        existing_red = (
            await db.execute(
                select(PromoRedemption).where(
                    and_(PromoRedemption.promo_code_id == promo.id, PromoRedemption.user_id == payment.user_id)
                )
            )
        ).scalars().first()
        if existing_red:
            return

        # Atomic conditional counter increment prevents over-claiming max_redemptions
        await db.execute(
            update(PromoCode)
            .where(
                and_(
                    PromoCode.id == promo.id,
                    (PromoCode.max_redemptions.is_(None)) | (PromoCode.times_redeemed < PromoCode.max_redemptions),
                )
            )
            .values(times_redeemed=PromoCode.times_redeemed + 1)
        )
        try:
            async with db.begin_nested():
                db.add(
                    PromoRedemption(
                        promo_code_id=promo.id,
                        user_id=payment.user_id,
                        discount_applied_paise=payment.discount_amount or 0,
                        final_price_paise=payment.amount,
                    )
                )
                await db.flush()
        except IntegrityError:
            pass

    @classmethod
    async def verify_payment(
        cls,
        db: AsyncSession,
        user: User,
        razorpay_order_id: str,
        razorpay_payment_id: str,
        razorpay_signature: str,
        plan_id: str,
    ) -> SubscriptionResponse:
        """
        Verifies client-provided Razorpay payment signature server-side with row-level lock.
        Upon verification, records captured payment and activates subscription idempotently.
        """
        # Acquire row lock to prevent concurrent verify + webhook double-activation
        query = (
            select(Payment)
            .where(and_(Payment.user_id == user.id, Payment.provider_order_id == razorpay_order_id))
            .with_for_update()
        )
        result = await db.execute(query)
        payment = result.scalars().first()

        if not payment:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Payment order not found for user.",
            )

        # Idempotency guard: block replay extensions on already captured orders
        if (payment.payment_status or "").upper() == PaymentStatus.CAPTURED.value:
            if not payment.provider_payment_id or payment.provider_payment_id == razorpay_payment_id:
                return await SubscriptionService.get_subscription_summary(db, user.id)
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Payment order has already been captured.",
            )

        # Prevent plan-swap attacks: bind strictly to the server-persisted plan_id on the order
        if payment.plan_id and plan_id and payment.plan_id.upper() != plan_id.upper():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Plan mismatch detected against original payment order.",
            )
        authoritative_plan_id = payment.plan_id or plan_id

        # Verify HMAC SHA256 signature
        expected_sig = cls.calculate_signature(
            razorpay_order_id, razorpay_payment_id, settings.RAZORPAY_KEY_SECRET
        )

        # Sandbox signature accepted strictly in automated test environment
        is_valid = hmac.compare_digest(expected_sig, razorpay_signature)
        if not is_valid and settings.ENVIRONMENT == "test" and razorpay_signature == "sandbox_test_signature_valid":
            is_valid = True

        if not is_valid:
            logger.error("Cryptographic signature mismatch for order %s", razorpay_order_id)
            payment.payment_status = PaymentStatus.FAILED.value
            await db.commit()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Payment verification failed: Invalid cryptographic signature.",
            )

        # Mark payment captured
        now = utc_now()
        payment.provider_payment_id = razorpay_payment_id
        payment.payment_status = PaymentStatus.CAPTURED.value
        payment.verified_at = now

        await cls._record_coupon_redemption_once(db, payment)

        # Activate subscription using strictly authoritative plan_id
        sub = await SubscriptionService.activate_subscription(
            db=db,
            user_id=user.id,
            plan_id=authoritative_plan_id,
            provider="razorpay",
            provider_sub_id=f"sub_{razorpay_payment_id}",
        )

        payment.subscription_id = sub.id
        await db.commit()

        return await SubscriptionService.get_subscription_summary(db, user.id)

    @classmethod
    async def process_webhook(
        cls,
        db: AsyncSession,
        raw_body: bytes,
        signature_header: Optional[str],
        event_id_header: Optional[str] = None,
    ) -> WebhookProcessingResult:
        """
        Processes Razorpay incoming webhooks idempotently:
        1. Verifies HMAC signature on raw body against RAZORPAY_WEBHOOK_SECRET.
        2. Deduplicates event using X-Razorpay-Event-Id header (Razorpay standard) or body fallback.
        3. Updates payment and subscription states in an atomic transaction.
        """
        is_prod = (settings.ENVIRONMENT or "").lower().strip() == "production"
        if is_prod and not settings.is_razorpay_webhook_configured:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Razorpay webhook secret is not configured.",
            )

        if not signature_header:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Missing X-Razorpay-Signature header.",
            )

        expected_sig = cls.calculate_webhook_signature(raw_body, settings.RAZORPAY_WEBHOOK_SECRET)
        is_valid = hmac.compare_digest(expected_sig, signature_header)

        # Sandbox testing bypass strictly in automated test environment
        if not is_valid and settings.ENVIRONMENT == "test" and signature_header == "sandbox_valid_webhook_signature":
            is_valid = True

        if not is_valid:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid webhook signature.",
            )

        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except Exception:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Malformed webhook JSON.")

        event_type = payload.get("event", "unknown")
        payload_root = payload.get("payload", {}) or {}
        payload_entity = (payload_root.get("payment") or {}).get("entity", {}) or {}
        order_entity = (payload_root.get("order") or {}).get("entity", {}) or {}
        order_id = payload_entity.get("order_id") or order_entity.get("id")
        payment_id = payload_entity.get("id")

        # Razorpay delivers unique event ID in X-Razorpay-Event-Id HTTP header; fall back deterministically
        raw_hdr_id = (event_id_header or "").strip()
        event_id = (
            raw_hdr_id
            or payload.get("event_id")
            or payload.get("id")
            or f"rzp:{event_type}:{payment_id or order_id or hashlib.sha256(raw_body).hexdigest()[:16]}"
        )

        # IDEMPOTENCY CHECK: Check if event_id has already been processed
        event_query = select(WebhookEvent).where(WebhookEvent.event_id == event_id)
        event_res = await db.execute(event_query)
        existing_event = event_res.scalars().first()

        if existing_event and (existing_event.processing_status or "").upper() == WebhookProcessingStatus.PROCESSED.value:
            logger.info("Duplicate webhook event %s ignored (idempotent)", event_id)
            return WebhookProcessingResult(
                status="duplicate",
                event_id=event_id,
                event_type=event_type,
                message="Event already processed.",
            )

        # Log new webhook event
        if not existing_event:
            new_event = WebhookEvent(
                provider="razorpay",
                event_id=event_id,
                event_type=event_type,
                processing_status=WebhookProcessingStatus.RECEIVED.value,
                payload_preview=str(payload)[:500],
            )
            db.add(new_event)
            await db.commit()
            existing_event = new_event

        # Handle specific events
        now = utc_now()

        if event_type in ("payment.captured", "order.paid") and order_id:
            pay_q = select(Payment).where(Payment.provider_order_id == order_id).with_for_update()
            pay_res = await db.execute(pay_q)
            pay_rec = pay_res.scalars().first()
            if pay_rec and (pay_rec.payment_status or "").upper() != PaymentStatus.CAPTURED.value:
                pay_rec.payment_status = PaymentStatus.CAPTURED.value
                pay_rec.provider_payment_id = payment_id or pay_rec.provider_payment_id
                pay_rec.verified_at = now
                await cls._record_coupon_redemption_once(db, pay_rec)
                notes = payload_entity.get("notes") or order_entity.get("notes") or {}
                authoritative_plan_id = pay_rec.plan_id or notes.get("plan_id") or "PLAN_CORE_PASS"
                sub = await SubscriptionService.activate_subscription(
                    db,
                    user_id=pay_rec.user_id,
                    plan_id=authoritative_plan_id,
                    provider="razorpay",
                    provider_sub_id=f"sub_{payment_id or order_id}",
                )
                pay_rec.subscription_id = sub.id

        elif event_type == "payment.failed" and order_id:
            pay_q = select(Payment).where(Payment.provider_order_id == order_id).with_for_update()
            pay_res = await db.execute(pay_q)
            pay_rec = pay_res.scalars().first()
            if pay_rec and (pay_rec.payment_status or "").upper() != PaymentStatus.CAPTURED.value:
                pay_rec.payment_status = PaymentStatus.FAILED.value

        elif event_type in ("refund.processed", "payment.refunded"):
            refund_entity = payload.get("payload", {}).get("refund", {}).get("entity", {}) or {}
            ref_payment_id = refund_entity.get("payment_id") or payment_id
            ref_amount = refund_entity.get("amount")
            pay_rec = None
            if ref_payment_id:
                pay_rec = (
                    await db.execute(select(Payment).where(Payment.provider_payment_id == ref_payment_id).with_for_update())
                ).scalars().first()
            elif order_id:
                pay_rec = (
                    await db.execute(select(Payment).where(Payment.provider_order_id == order_id).with_for_update())
                ).scalars().first()
            if pay_rec and (pay_rec.payment_status or "").upper() != PaymentStatus.REFUNDED.value:
                is_full = ref_amount is None or int(ref_amount) >= int(pay_rec.amount or 0)
                if is_full:
                    pay_rec.payment_status = PaymentStatus.REFUNDED.value
                    if pay_rec.subscription_id:
                        sub_rec = (
                            await db.execute(select(Subscription).where(Subscription.id == pay_rec.subscription_id))
                        ).scalars().first()
                        if sub_rec:
                            sub_rec.status = SubscriptionStatus.CANCELLED.value
                    from app.services.auth_cache import AuthCache
                    await AuthCache.invalidate_subscription(pay_rec.user_id)

        elif event_type == "subscription.halted":
            sub_id = payload.get("payload", {}).get("subscription", {}).get("entity", {}).get("id")
            if sub_id:
                sub_q = select(Subscription).where(Subscription.provider_subscription_id == sub_id)
                sub_res = await db.execute(sub_q)
                sub_rec = sub_res.scalars().first()
                if sub_rec:
                    sub_rec.status = SubscriptionStatus.HALTED.value

        elif event_type == "subscription.cancelled":
            sub_id = payload.get("payload", {}).get("subscription", {}).get("entity", {}).get("id")
            if sub_id:
                sub_q = select(Subscription).where(Subscription.provider_subscription_id == sub_id)
                sub_res = await db.execute(sub_q)
                sub_rec = sub_res.scalars().first()
                if sub_rec:
                    sub_rec.status = SubscriptionStatus.CANCELLED.value

        existing_event.processing_status = WebhookProcessingStatus.PROCESSED.value
        existing_event.processed_at = now
        await db.commit()

        return WebhookProcessingResult(
            status="processed",
            event_id=event_id,
            event_type=event_type,
            message="Webhook event processed successfully.",
        )

    @classmethod
    async def list_payments(cls, db: AsyncSession, user_id: str) -> List[Payment]:
        """Lists payment history for a user."""
        query = select(Payment).where(Payment.user_id == user_id).order_by(Payment.created_at.desc())
        result = await db.execute(query)
        return list(result.scalars().all())

