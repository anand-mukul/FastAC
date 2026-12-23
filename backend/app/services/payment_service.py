"""
FastAC — Razorpay Payment & Webhook Integration Service
Enforces server-calculated pricing, HMAC SHA-256 signature verification, and idempotent webhook processing.
"""

import asyncio
import hmac
import hashlib
import json
import uuid
from datetime import timedelta
from typing import List, Optional
from sqlalchemy import select, and_, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from fastapi import HTTPException, status

from app.core.config import settings
from app.core.logging import get_logger
from app.db.base import ensure_utc, utc_now

logger = get_logger("fastac.payments")
from app.models.user import User
from app.models.subscription import Plan, Subscription, Payment, WebhookEvent, PromoCode, PromoRedemption
from app.models.enums import PaymentStatus, WebhookProcessingStatus, SubscriptionStatus, PlanTier
from app.schemas.payment import (
    CreateOrderResponse,
    SubscriptionResponse,
    WebhookProcessingResult,
)
from app.services.subscription_service import SubscriptionService
from app.services.promo_service import PromoService
from app.services.access import lock_state, reconcile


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
        normalized_plan_id = plan_id.strip().upper()
        is_topup = normalized_plan_id.startswith("TOPUP:")
        credit_amount = 0
        if is_topup:
            from app.services.platform_settings import get_topup_packs_config
            topup_cfg = await get_topup_packs_config(db)
            if not topup_cfg.get("enabled"):
                raise HTTPException(403, "Top-up credits are currently unavailable.")
            if (coupon_code or "").strip():
                raise HTTPException(400, "Coupons cannot be applied to top-up packs.")
            pack_id = normalized_plan_id.split(":", 1)[1]
            pack = next((p for p in topup_cfg.get("packs", []) if p.get("id") == pack_id and p.get("active", True)), None)
            if not pack:
                raise HTTPException(400, f"Invalid or inactive top-up pack '{pack_id}'.")
            plan_key = normalized_plan_id
            plan_name = pack["name"]
            plan_currency = "INR"
            plan_price = int(pack["price_paise"])
            credit_amount = int(pack["requests"])
            if plan_price < 100 or credit_amount < 1:
                raise HTTPException(400, "Invalid top-up pack configuration.")
            final_price = plan_price
            discount_paise = 0
            applied_code = None
            reward = None
            state = await lock_state(db, user.id)
            active_paid = await db.scalar(
                select(Subscription.id).where(
                    Subscription.user_id == user.id,
                    Subscription.status == SubscriptionStatus.ACTIVE.value,
                    Subscription.current_period_end > utc_now(),
                    Subscription.plan_id.in_(("PLAN_CORE_PASS", "PLAN_AUTOPILOT_PASS")),
                )
            )
            if not active_paid:
                raise HTTPException(403, "Boost packs require an active Core or AutoPilot pass.")
        else:
            # Checkout uses the current database price even when other workers cache plan metadata.
            plan = await db.get(Plan, normalized_plan_id, populate_existing=True)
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
            plan_key = plan.id
            plan_name = plan.name
            plan_currency = plan.currency
            plan_price = plan.price
            final_price = plan.price
            discount_paise = 0
            applied_code = None
            reward = None
            clean = (coupon_code or "").strip().upper()
            state = await lock_state(db, user.id)
            if clean.startswith("FX-"):
                reward = state
                if not reward.reward or reward.reward != clean or plan.id not in ("PLAN_CORE_PASS", "PLAN_AUTOPILOT_PASS"):
                    raise HTTPException(400, "Invalid personal offer.")
                if reward.reward_order:
                    previous = await db.scalar(select(Payment).where(
                        Payment.user_id == user.id, Payment.provider_order_id == reward.reward_order))
                    if not previous or previous.payment_status in ("CAPTURED", "REFUNDED"):
                        raise HTTPException(409, "Offer already used.")
                    if previous.plan_id != plan.id:
                        raise HTTPException(409, "Offer reserved for the original pass. Resume that checkout.")
                    return CreateOrderResponse(order_id=previous.provider_order_id, amount=previous.amount,
                        currency=previous.currency, key_id=settings.RAZORPAY_KEY_ID, plan_id=plan.id,
                        plan_name=plan.name, discount_amount=previous.discount_amount, coupon_applied=clean, resumed=True)
                applied_code = clean
                discount_paise = plan.price // 2
                final_price = plan.price - discount_paise
            elif clean:
                promo_model = await PromoService.get_promo_model(db, coupon_code)
                validation = PromoService.validate_code(coupon_code, plan.price, promo_model=promo_model, target_plan_id=plan.id)
                if await db.scalar(select(PromoRedemption.id).where(
                        PromoRedemption.user_id == user.id, PromoRedemption.promo_code_id == promo_model.id)):
                    raise HTTPException(409, "This account already used that coupon.")
                discount_paise = validation["discount_paise"]
                final_price = validation["final_price"]
                applied_code = validation["code"]
                if validation.get("is_free") or final_price <= 0:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Promo code '{applied_code}' grants a 100% free pass. Redeem it directly without Razorpay checkout.",
                    )
                if 0 < final_price < 100:
                    final_price = 100
                    discount_paise = max(0, plan.price - final_price)

        # Collapse simultaneous requests and retries after a lost response.
        pending = select(Payment).where(
            Payment.user_id == user.id, Payment.coupon_code == applied_code,
            Payment.payment_status.in_(["CREATED", "FAILED", "AUTHORIZED"]))
        if not applied_code:
            pending = pending.where(Payment.plan_id == plan_key,
                                    Payment.created_at >= utc_now() - timedelta(minutes=15))
        previous = await db.scalar(pending.order_by(Payment.created_at.desc()).limit(1))
        if previous:
            if previous.plan_id != plan_key or previous.amount != final_price or previous.currency != plan_currency:
                can_supersede = (
                    not applied_code
                    and previous.plan_id == plan_key
                    and previous.payment_status in ("CREATED", "FAILED")
                    and settings.is_razorpay_configured
                )
                if not can_supersede:
                    raise HTTPException(
                        409,
                        "Plan pricing changed while an earlier order is still open. Check Billing or wait 15 minutes before retrying.",
                    )
                attempts = await cls._attempts(previous.provider_order_id)
                if any(item.get("status") != "failed" for item in attempts):
                    raise HTTPException(409, "Check the original order in Billing before retrying.")
                previous.payment_status = PaymentStatus.FAILED.value
                await db.flush()
            else:
                return CreateOrderResponse(order_id=previous.provider_order_id, amount=previous.amount,
                    currency=previous.currency, key_id=settings.RAZORPAY_KEY_ID, plan_id=plan_key,
                    plan_name=plan_name, discount_amount=previous.discount_amount, coupon_applied=applied_code, resumed=True)

        has_live_rzp = settings.ENVIRONMENT != "test" and settings.is_razorpay_configured
        if settings.ENVIRONMENT != "test" and not has_live_rzp:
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
                    "currency": (plan_currency or "INR").upper(),
                    "receipt": f"rcpt_{uuid.uuid4().hex}",
                    "payment_capture": True,
                    "notes": {"plan_id": plan_key},
                }
                rzp_order = await asyncio.wait_for(
                    asyncio.to_thread(client.order.create, data=order_payload),
                    timeout=15.0,
                )
                if (rzp_order.get("amount") != final_price or rzp_order.get("currency") != order_payload["currency"]
                        or not rzp_order["id"].startswith("order_")):
                    raise ValueError("Unexpected gateway order")
                order_id = rzp_order["id"]
            except Exception:
                raise HTTPException(502, "Payment gateway unavailable. Please retry.") from None

        payment_record = Payment(
            user_id=user.id,
            plan_id=plan_key,
            provider="razorpay",
            provider_order_id=order_id,
            amount=final_price,
            currency=plan_currency,
            payment_status=PaymentStatus.CREATED.value,
            coupon_code=applied_code,
            discount_amount=discount_paise,
            credit_amount=credit_amount,
        )
        if reward:
            reward.reward_order = order_id
        db.add(payment_record)
        await db.commit()

        return CreateOrderResponse(
            order_id=order_id,
            amount=final_price,
            currency=plan_currency,
            key_id=settings.RAZORPAY_KEY_ID,
            plan_id=plan_key,
            plan_name=plan_name,
            discount_amount=discount_paise,
            coupon_applied=applied_code,
        )

    @classmethod
    async def _record_coupon_redemption_once(cls, db: AsyncSession, payment: Payment) -> None:
        """Atomically claims a promotional coupon slot & records PromoRedemption once per user."""
        if not payment.coupon_code or payment.coupon_code.startswith("FX-"):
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
        inc_result = await db.execute(
            update(PromoCode)
            .where(
                and_(
                    PromoCode.id == promo.id,
                    (PromoCode.max_redemptions.is_(None)) | (PromoCode.times_redeemed < PromoCode.max_redemptions),
                )
            )
            .values(times_redeemed=PromoCode.times_redeemed + 1)
        )
        if inc_result.rowcount != 1:
            logger.warning(
                "Promo %s reached max_redemptions during capture of payment %s; activating paid order.",
                promo.code,
                payment.provider_order_id,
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
    async def _attempts(cls, order_id: str):
        if not settings.is_razorpay_configured:
            raise HTTPException(503, "Payment lookup unavailable. Do not pay again if debited.")
        try:
            import razorpay
            gateway = razorpay.Client(auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET))
            response = await asyncio.wait_for(asyncio.to_thread(gateway.order.payments, order_id), 10)
            items = response["items"]
            if not isinstance(items, list) or any(not isinstance(item, dict) for item in items):
                raise ValueError()
            return items
        except Exception:
            raise HTTPException(503, "Payment lookup unavailable. Do not pay again if debited.") from None

    @staticmethod
    def _validate_capture(payment, entity):
        refunded = entity.get("amount_refunded", 0)
        if (not payment.plan_id or not isinstance(entity.get("id"), str) or not entity["id"].startswith("pay_")
                or entity.get("order_id") != payment.provider_order_id
                or entity.get("currency") != payment.currency or entity.get("amount") != payment.amount
                or entity.get("status", "captured") != "captured" or entity.get("captured") is False
                or entity.get("refund_status") == "full" or type(refunded) is not int or not 0 <= refunded < payment.amount):
            raise HTTPException(409, "Payment details do not match. Contact support before retrying.")
        payment.refunded_amount = max(payment.refunded_amount, refunded)

    @staticmethod
    def _is_topup(payment: Payment) -> bool:
        return (payment.plan_id or "").upper().startswith("TOPUP:")

    @classmethod
    async def _grant_topup_credits(cls, db: AsyncSession, payment: Payment) -> None:
        if payment.credit_amount <= 0:
            raise HTTPException(409, "Invalid top-up credit amount. Contact support.")
        from app.models.access import CreditLedger
        if db.get_bind().dialect.name == "postgresql":
            from sqlalchemy.dialects.postgresql import insert
        else:
            from sqlalchemy.dialects.sqlite import insert
        await db.execute(insert(CreditLedger).values(
            id=str(uuid.uuid4()), user_id=payment.user_id, delta=payment.credit_amount,
            entry_type="TOPUP_PURCHASE", payment_id=payment.id,
            idempotency_key=f"topup_cap:{payment.id}", note=payment.plan_id, created_at=utc_now(),
        ).on_conflict_do_nothing(index_elements=["idempotency_key"]))

    @classmethod
    async def _clawback_topup_credits(cls, db: AsyncSession, payment: Payment, *, full: bool = False) -> None:
        if payment.credit_amount <= 0 or payment.amount <= 0:
            return
        from sqlalchemy import func
        from app.models.access import CreditLedger
        already_clawed = -int(await db.scalar(
            select(func.coalesce(func.sum(CreditLedger.delta), 0)).where(
                CreditLedger.payment_id == payment.id, CreditLedger.entry_type == "REFUND_CLAWBACK"
            )
        ) or 0)
        target = payment.credit_amount if full else min(
            payment.credit_amount, round(payment.credit_amount * payment.refunded_amount / payment.amount)
        )
        to_claw = target - already_clawed
        if to_claw <= 0:
            return
        idem = f"clawback_full:{payment.id}" if full else f"clawback_part:{payment.id}:{target}"
        if db.get_bind().dialect.name == "postgresql":
            from sqlalchemy.dialects.postgresql import insert
        else:
            from sqlalchemy.dialects.sqlite import insert
        await db.execute(insert(CreditLedger).values(
            id=str(uuid.uuid4()), user_id=payment.user_id, delta=-to_claw,
            entry_type="REFUND_CLAWBACK", payment_id=payment.id,
            idempotency_key=idem, note=payment.plan_id, created_at=utc_now(),
        ).on_conflict_do_nothing(index_elements=["idempotency_key"]))

    @classmethod
    async def _activate(cls, db, payment, payment_id):
        if payment.payment_status in ("CAPTURED", "REFUNDED"):
            return
        if not payment.plan_id or not payment_id:
            raise HTTPException(409, "Incomplete payment details. Contact support.")
        payment.provider_payment_id = payment_id
        payment.payment_status = PaymentStatus.CAPTURED.value
        payment.verified_at = utc_now()
        if cls._is_topup(payment):
            await cls._grant_topup_credits(db, payment)
            await db.commit()
            from app.services.auth_cache import AuthCache
            await AuthCache.invalidate_user(payment.user_id)
            return
        await cls._record_coupon_redemption_once(db, payment)
        await SubscriptionService.activate_subscription(
            db=db, user_id=payment.user_id, plan_id=payment.plan_id, provider="razorpay",
            provider_sub_id=f"sub_{payment_id}", payment=payment)

    @classmethod
    async def _fetch_payment_and_refunds(cls, payment_id: str):
        if not settings.is_razorpay_configured:
            raise HTTPException(503, "Refund lookup unavailable. Check Razorpay before retrying.")
        try:
            import razorpay
            gateway = razorpay.Client(auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET))
            payment_entity = await asyncio.wait_for(asyncio.to_thread(gateway.payment.fetch, payment_id), 10)
            refunds_resp = await asyncio.wait_for(
                asyncio.to_thread(gateway.payment.fetch_multiple_refund, payment_id), 10
            )
            items = refunds_resp.get("items", []) if isinstance(refunds_resp, dict) else refunds_resp
            if not isinstance(payment_entity, dict) or not isinstance(items, list) or any(
                not isinstance(item, dict) for item in items
            ):
                raise ValueError()
            return payment_entity, items
        except Exception:
            raise HTTPException(503, "Refund lookup unavailable. Check Razorpay before retrying.") from None

    @classmethod
    async def _apply_full_refund(cls, db: AsyncSession, pay_rec: Payment) -> Optional[str]:
        """Mark payment refunded, roll back active extension to unexpired parent pass if safe, and reconcile limits.
        Caller must hold lock_state(db, pay_rec.user_id) and call AuthCache.invalidate_user after commit.
        """
        now = utc_now()
        pay_rec.payment_status = PaymentStatus.REFUNDED.value
        pay_rec.pending_refund = None
        if cls._is_topup(pay_rec):
            await cls._clawback_topup_credits(db, pay_rec, full=True)
            return None
        target_plan: Optional[Plan] = None
        restored_sub_id: Optional[str] = None

        if pay_rec.subscription_id:
            sub_rec = await db.scalar(
                select(Subscription).where(Subscription.id == pay_rec.subscription_id).with_for_update()
            )
            if sub_rec and sub_rec.status == SubscriptionStatus.ACTIVE.value:
                sub_rec.status = SubscriptionStatus.CANCELLED.value
                # Option B rollback: restore immediate unexpired replaced pass if its payment wasn't refunded.
                parent_end = ensure_utc(sub_rec.replaced_period_end)
                if sub_rec.replaced_subscription_id and sub_rec.replaced_plan_id and parent_end and parent_end > now:
                    parent_refunded = await db.scalar(
                        select(Payment.id).where(
                            Payment.subscription_id == sub_rec.replaced_subscription_id,
                            Payment.payment_status == PaymentStatus.REFUNDED.value,
                        ).limit(1)
                    )
                    parent_plan = await SubscriptionService.get_plan_by_id(db, sub_rec.replaced_plan_id)
                    if not parent_refunded and parent_plan and parent_plan.active:
                        parent_sub = await db.scalar(
                            select(Subscription).where(
                                Subscription.id == sub_rec.replaced_subscription_id,
                                Subscription.user_id == pay_rec.user_id,
                            ).with_for_update()
                        )
                        if parent_sub:
                            parent_sub.status = SubscriptionStatus.ACTIVE.value
                            parent_sub.current_period_end = parent_end
                            restored_sub_id = parent_sub.id
                        else:
                            restored = Subscription(
                                user_id=pay_rec.user_id,
                                plan_id=parent_plan.id,
                                billing_provider="system",
                                status=SubscriptionStatus.ACTIVE.value,
                                current_period_start=now,
                                current_period_end=parent_end,
                                cancel_at_period_end=False,
                            )
                            db.add(restored)
                            await db.flush()
                            restored_sub_id = restored.id
                        target_plan = parent_plan

        if target_plan is None:
            has_other_active = await db.scalar(
                select(Subscription.id).where(
                    Subscription.user_id == pay_rec.user_id,
                    Subscription.status == SubscriptionStatus.ACTIVE.value,
                    Subscription.current_period_end > now,
                ).limit(1)
            )
            if not has_other_active:
                target_plan = await SubscriptionService.get_plan_by_id(db, PlanTier.FREE.value)

        if target_plan is not None:
            await reconcile(db, pay_rec.user_id, target_plan)
        return restored_sub_id

    @classmethod
    async def reconcile_refund(cls, db: AsyncSession, payment_id: str):
        """Fetch confirmed refund state from Razorpay outside the lock, then reconcile atomically."""
        pay = await db.scalar(select(Payment).where(Payment.id == payment_id))
        if not pay:
            raise HTTPException(404, "Payment record not found.")
        if pay.payment_status not in (PaymentStatus.CAPTURED.value, PaymentStatus.REFUNDED.value) or not pay.provider_payment_id:
            raise HTTPException(409, "Only captured or refunded payments with a payment ID can be reconciled.")

        payment_entity, refunds_list = await cls._fetch_payment_and_refunds(pay.provider_payment_id)

        await lock_state(db, pay.user_id)
        pay = await db.scalar(
            select(Payment).where(Payment.id == payment_id).with_for_update().execution_options(populate_existing=True)
        )
        if not pay:
            raise HTTPException(404, "Payment record not found.")

        if (
            payment_entity.get("id") != pay.provider_payment_id
            or payment_entity.get("order_id") != pay.provider_order_id
            or payment_entity.get("currency") != pay.currency
            or payment_entity.get("amount") != pay.amount
        ):
            raise HTTPException(409, "Gateway payment details do not match local ledger.")

        seen_ids = set()
        confirmed_total = 0
        pending_status: Optional[str] = None
        for entry in refunds_list:
            ref_id = entry.get("id")
            ref_amt = entry.get("amount")
            ref_status = entry.get("status")
            if (
                not isinstance(ref_id, str)
                or ref_id in seen_ids
                or entry.get("payment_id") != pay.provider_payment_id
                or entry.get("currency", pay.currency) != pay.currency
                or type(ref_amt) is not int
                or ref_amt < 0
            ):
                raise HTTPException(409, "Unexpected refund record returned by gateway.")
            seen_ids.add(ref_id)
            if ref_status == "processed":
                confirmed_total += ref_amt
            if pay.pending_refund and ref_id == pay.pending_refund:
                pending_status = str(ref_status or "")

        reported_total = payment_entity.get("amount_refunded")
        if reported_total is not None:
            if type(reported_total) is not int or reported_total < 0 or reported_total > pay.amount:
                raise HTTPException(409, "Unexpected refunded balance reported by gateway.")
            if reported_total != confirmed_total:
                raise HTTPException(409, "Refund balance mismatch between payment and refund list.")

        if confirmed_total > pay.amount or confirmed_total < pay.refunded_amount:
            raise HTTPException(409, "Confirmed refund total is inconsistent with local ledger.")

        prev_refunded = pay.refunded_amount
        cleared_pending = False
        restored_sub_id: Optional[str] = None
        pay.refunded_amount = max(pay.refunded_amount, confirmed_total)

        if pay.pending_refund and pending_status in ("processed", "failed"):
            pay.pending_refund = None
            cleared_pending = True

        full_refund_applied = False
        if pay.refunded_amount == pay.amount and pay.payment_status != PaymentStatus.REFUNDED.value:
            restored_sub_id = await cls._apply_full_refund(db, pay)
            full_refund_applied = True
        else:
            if cls._is_topup(pay) and pay.refunded_amount > prev_refunded:
                await cls._clawback_topup_credits(db, pay, full=False)
            if pay.payment_status == PaymentStatus.REFUNDED.value and pay.pending_refund:
                pay.pending_refund = None
                cleared_pending = True

        if pay.payment_status == PaymentStatus.REFUNDED.value:
            reconciled_status = "REFUNDED"
        elif pending_status == "pending":
            reconciled_status = "PENDING"
        elif pay.refunded_amount > 0:
            reconciled_status = "PARTIAL"
        elif pending_status == "failed":
            reconciled_status = "FAILED"
        else:
            reconciled_status = "NONE"

        return {
            "payment": pay,
            "previous_refunded_amount": prev_refunded,
            "cleared_pending_refund": cleared_pending,
            "full_refund_applied": full_refund_applied,
            "restored_subscription_id": restored_sub_id,
            "reconciled_status": reconciled_status,
        }

    @classmethod
    async def check_order(cls, db: AsyncSession, user: User, order_id: str):
        """Fetch outside the critical section, then re-read under the same lock as capture."""
        query = select(Payment).where(Payment.user_id == user.id, Payment.provider_order_id == order_id)
        payment = await db.scalar(query)
        if not payment:
            raise HTTPException(404, "Payment order not found.")
        if payment.payment_status not in ("CAPTURED", "REFUNDED"):
            attempts = await cls._attempts(order_id)
            await lock_state(db, user.id)
            payment = await db.scalar(query.with_for_update().execution_options(populate_existing=True))
            if not payment:
                raise HTTPException(404, "Payment order not found.")
            if payment.payment_status not in ("CAPTURED", "REFUNDED"):
                paid = [item for item in attempts if item.get("status") == "captured"]
                if any(item.get("order_id") != order_id for item in attempts) or len(paid) > 1:
                    raise HTTPException(409, "Unexpected payment details. Contact support before retrying.")
                if paid:
                    cls._validate_capture(payment, paid[0])
                    await cls._activate(db, payment, paid[0]["id"])
                elif any(item.get("status") == "refunded" for item in attempts):
                    refunded = [item for item in attempts if item.get("status") == "refunded"]
                    if len(refunded) > 1:
                        raise HTTPException(409, "Multiple refunded attempts detected. Contact support.")
                    item = refunded[0]
                    if (not isinstance(item.get("id"), str) or not item["id"].startswith("pay_")
                            or item.get("amount") != payment.amount
                            or item.get("currency") != payment.currency
                            or item.get("amount_refunded") != payment.amount):
                        raise HTTPException(409, "Refund needs review. Contact support.")
                    payment.provider_payment_id = item["id"]
                    payment.payment_status = PaymentStatus.REFUNDED.value
                    payment.refunded_amount = payment.amount
                    payment.pending_refund = None
                    await db.commit()
                elif any(i.get("status") != "failed" for i in attempts) or payment.payment_status == "AUTHORIZED":
                    return {"status": "PENDING"}
                else:
                    if attempts:
                        payment.payment_status = PaymentStatus.FAILED.value
                        await db.commit()
                    return {"status": "UNPAID"}
        if payment.payment_status == "REFUNDED":
            return {"status": "REFUNDED"}
        if cls._is_topup(payment):
            return {"status": "ACTIVE"}
        if not payment.subscription_id:
            return {"status": "REVIEW"}
        current = await SubscriptionService.get_subscription_summary(db, user.id)
        return {"status": "ACTIVE" if current.id == payment.subscription_id and current.status == "ACTIVE"
                else "PREVIOUS"}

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
        await lock_state(db, user.id)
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

        normalized_plan_id = (plan_id or "").strip().upper()
        if not payment.plan_id or payment.plan_id != normalized_plan_id:
            raise HTTPException(400, "Plan mismatch detected against original payment order.")
        if settings.ENVIRONMENT != "test" and not settings.is_razorpay_configured:
            raise HTTPException(503, "Payment verification unavailable.")
        expected_sig = cls.calculate_signature(razorpay_order_id, razorpay_payment_id, settings.RAZORPAY_KEY_SECRET)
        test_signature = settings.ENVIRONMENT == "test" and razorpay_signature == "sandbox_test_signature_valid"
        if not hmac.compare_digest(expected_sig, razorpay_signature) and not test_signature:
            raise HTTPException(400, "Payment verification failed: Invalid cryptographic signature.")
        # Idempotency guard: block replay extensions on already captured orders
        if payment.payment_status == PaymentStatus.REFUNDED.value:
            raise HTTPException(409, "Payment refunded.")
        if (payment.payment_status or "").upper() == PaymentStatus.CAPTURED.value:
            if payment.provider_payment_id == razorpay_payment_id:
                current = await SubscriptionService.get_subscription_summary(db, user.id)
                if cls._is_topup(payment) or (payment.subscription_id and current.id == payment.subscription_id and current.status == "ACTIVE"):
                    return current
                raise HTTPException(409, "Payment previously recorded. Review your pass in Billing.")
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Payment order has already been captured.",
            )

        if settings.ENVIRONMENT != "test" and settings.is_razorpay_configured:
            try:
                import razorpay
                gateway = razorpay.Client(auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET))
                captured = await asyncio.wait_for(
                    asyncio.to_thread(gateway.payment.fetch, razorpay_payment_id), timeout=10)
            except Exception:
                raise HTTPException(503, "Payment confirmation pending. Check billing before retrying.") from None
            if captured.get("id") != razorpay_payment_id or captured.get("status") != "captured":
                raise HTTPException(409, "Payment not confirmed. Check billing before retrying.")
            cls._validate_capture(payment, captured)
        await cls._activate(db, payment, razorpay_payment_id)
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
        if settings.ENVIRONMENT != "test" and not settings.is_razorpay_webhook_configured:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Razorpay webhook secret is not configured.",
            )

        if not signature_header or not signature_header.isascii() or len(signature_header) > 128:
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

        if not isinstance(payload, dict) or not isinstance(payload.get("payload"), dict):
            raise HTTPException(400, "Invalid webhook payload.")
        event_type = payload.get("event")
        if not isinstance(event_type, str) or not 1 <= len(event_type) <= 100:
            raise HTTPException(400, "Invalid webhook type.")
        payload_root = payload.get("payload", {}) or {}
        for key in ("payment", "order", "refund", "subscription"):
            obj = payload_root.get(key, {})
            if not isinstance(obj, dict) or not isinstance(obj.get("entity", {}), dict):
                raise HTTPException(400, "Invalid webhook entity.")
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
            or f"rzp:{hashlib.sha256(raw_body).hexdigest()}"
        )
        if not isinstance(event_id, str) or len(event_id) > 100:
            raise HTTPException(400, "Invalid event reference.")
        # Claim the event atomically, without logging customer details or gateway notes.
        if db.get_bind().dialect.name == "postgresql":
            from sqlalchemy.dialects.postgresql import insert
        else:
            from sqlalchemy.dialects.sqlite import insert
        await db.execute(insert(WebhookEvent).values(
            provider="razorpay", event_id=event_id, event_type=event_type,
            processing_status=WebhookProcessingStatus.RECEIVED.value,
        ).on_conflict_do_nothing(index_elements=["event_id"]))
        event_query = select(WebhookEvent).where(WebhookEvent.event_id == event_id).with_for_update()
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

        now = utc_now()
        refund_invalidated_user: Optional[str] = None

        if event_type in ("payment.captured", "order.paid", "payment.failed"):
            if not order_id:
                raise HTTPException(400, "Missing order reference.")
            owner = await db.scalar(select(Payment.user_id).where(Payment.provider_order_id == order_id))
            if owner:
                await lock_state(db, owner)
            pay_rec = await db.scalar(select(Payment).where(Payment.provider_order_id == order_id).with_for_update())
            if pay_rec and pay_rec.payment_status not in ("CAPTURED", "REFUNDED"):
                if event_type == "payment.failed":
                    if pay_rec.payment_status == "CREATED":
                        pay_rec.payment_status = PaymentStatus.FAILED.value
                else:
                    if order_entity and order_entity.get("id") != order_id:
                        raise HTTPException(409, "Conflicting order references.")
                    if not payment_id and event_type == "order.paid":
                        captures = [p for p in await cls._attempts(order_id) if p.get("status") == "captured"]
                        if len(captures) != 1:
                            raise HTTPException(503, "Waiting for capture information.")
                        payload_entity = captures[0]
                    cls._validate_capture(pay_rec, payload_entity)
                    await cls._activate(db, pay_rec, payload_entity["id"])

        elif event_type == "refund.failed":
            refund = payload_root.get("refund", {}).get("entity", {})
            if refund.get("id") and refund.get("payment_id"):
                await db.execute(update(Payment).where(
                    Payment.provider_payment_id == refund["payment_id"],
                    Payment.pending_refund == refund["id"]).values(pending_refund=None))
        elif event_type in ("refund.processed", "payment.refunded"):
            refund_entity = payload.get("payload", {}).get("refund", {}).get("entity", {}) or {}
            ref_payment_id = refund_entity.get("payment_id") or payment_id
            ref_amount = refund_entity.get("amount") or payload_entity.get("amount_refunded")
            if not ref_payment_id or type(ref_amount) is not int or ref_amount <= 0:
                raise HTTPException(400, "Incomplete refund details.")
            pay_rec = None
            ref_query = select(Payment).where(Payment.provider_payment_id == ref_payment_id)
            pay_rec = await db.scalar(ref_query)
            if not pay_rec:
                # A refund can reach us before its capture. Leave it retryable.
                raise HTTPException(503, "Awaiting the original payment.")
            await lock_state(db, pay_rec.user_id)
            pay_rec = await db.scalar(ref_query.with_for_update().execution_options(populate_existing=True))
            if (ref_amount > pay_rec.amount or (order_id and order_id != pay_rec.provider_order_id)
                    or (payment_id and payment_id != ref_payment_id)
                    or payload_entity.get("currency", pay_rec.currency) != pay_rec.currency
                    or refund_entity.get("currency", pay_rec.currency) != pay_rec.currency):
                raise HTTPException(409, "Refund details do not match.")
            if pay_rec and (pay_rec.payment_status or "").upper() != PaymentStatus.REFUNDED.value:
                # Use cumulative amounts, never add event deltas. Different event IDs
                # can describe the same refund and events can arrive out of order.
                total = payload_entity.get("amount_refunded")
                if ref_amount == pay_rec.amount:
                    total = ref_amount
                if not total:
                    attempts = await cls._attempts(pay_rec.provider_order_id)
                    total = next((attempt.get("amount_refunded") for attempt in attempts
                                  if attempt.get("id") == ref_payment_id
                                  and attempt.get("order_id") == pay_rec.provider_order_id
                                  and attempt.get("currency") == pay_rec.currency
                                  and attempt.get("amount") == pay_rec.amount), None)
                if type(total) is not int or not ref_amount <= total <= pay_rec.amount:
                    raise HTTPException(503, "Waiting for the confirmed refund balance.")
                pay_rec.refunded_amount = max(pay_rec.refunded_amount, total)
                is_full = pay_rec.refunded_amount == pay_rec.amount
                if is_full or pay_rec.pending_refund == refund_entity.get("id"):
                    pay_rec.pending_refund = None
                if is_full:
                    await cls._apply_full_refund(db, pay_rec)
                    refund_invalidated_user = pay_rec.user_id
                elif cls._is_topup(pay_rec):
                    await cls._clawback_topup_credits(db, pay_rec, full=False)
                    refund_invalidated_user = pay_rec.user_id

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
        if refund_invalidated_user:
            from app.services.auth_cache import AuthCache
            await AuthCache.invalidate_user(refund_invalidated_user)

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

