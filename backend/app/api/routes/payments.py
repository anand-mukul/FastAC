"""
FastAC — Razorpay Payment Endpoints
Handles order creation, signature verification, webhook intake, and payment audit history.
"""

import html
import json
import uuid
from urllib.parse import urlencode
from typing import List, Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import enforce_scoped_rate_limit
from app.db.session import get_db
from app.models.user import User
from app.schemas.payment import (
    CheckOrderRequest,
    CreateOrderRequest,
    CreateOrderResponse,
    PaymentHistoryItem,
    VerifyPaymentRequest,
    VerifyPaymentResponse,
    WebhookProcessingResult,
)
from app.services.payment_service import PaymentService
from app.services.subscription_service import SubscriptionService
from app.services.entitlement_service import get_current_user

router = APIRouter(prefix="/payments", tags=["Payments"])


@router.post("/create-order", response_model=CreateOrderResponse)
async def create_payment_order(
    payload: CreateOrderRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Creates a server-calculated Razorpay order for the selected plan.
    Client-supplied pricing is strictly disallowed.
    Supports promotional discount coupons.
    """
    await enforce_scoped_rate_limit("checkout", user.id, limit=10)
    return await PaymentService.create_order(
        db, user, payload.plan_id, coupon_code=payload.coupon_code
    )


@router.post("/verify", response_model=VerifyPaymentResponse)
async def verify_payment_signature(
    payload: VerifyPaymentRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Verifies payment signature using server-side Razorpay secret and activates subscription.
    """
    await enforce_scoped_rate_limit("checkout_verify", user.id, limit=20)
    updated_sub = await PaymentService.verify_payment(
        db=db,
        user=user,
        razorpay_order_id=payload.razorpay_order_id,
        razorpay_payment_id=payload.razorpay_payment_id,
        razorpay_signature=payload.razorpay_signature,
        plan_id=payload.plan_id,
    )
    return VerifyPaymentResponse(
        success=True,
        message="Payment verified successfully. Subscription activated.",
        subscription=updated_sub,
    )


@router.post("/check")
async def check_order(
    payload: CheckOrderRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Recover a missed checkout callback using the provider's order records."""
    await enforce_scoped_rate_limit("checkout_check", user.id, limit=6)
    return await PaymentService.check_order(db, user, payload.razorpay_order_id)


@router.post("/webhook", response_model=WebhookProcessingResult)
async def handle_razorpay_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db),
    x_razorpay_signature: Optional[str] = Header(default=None, alias="X-Razorpay-Signature"),
    x_razorpay_event_id: Optional[str] = Header(default=None, alias="X-Razorpay-Event-Id"),
):
    """
    Ingests and processes Razorpay webhooks idempotently with raw HMAC signature verification.
    """
    raw_body = bytearray()
    async for part in request.stream():
        if len(raw_body) + len(part) > 256 * 1024:
            raise HTTPException(413, "Webhook body too large.")
        raw_body.extend(part)
    return await PaymentService.process_webhook(
        db, bytes(raw_body), x_razorpay_signature, event_id_header=x_razorpay_event_id
    )


@router.get("/topups")
async def get_topup_packs(db: AsyncSession = Depends(get_db)):
    from app.services.platform_settings import get_topup_packs_config
    cfg = await get_topup_packs_config(db)
    if not cfg.get("enabled"):
        return {"enabled": False, "packs": []}
    return {
        "enabled": True,
        "packs": [p for p in cfg.get("packs", []) if p.get("active", True)],
    }


@router.get("/history", response_model=List[PaymentHistoryItem])
async def get_payment_history(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Retrieves payment history for the authenticated user."""
    payments = await PaymentService.list_payments(db, user.id)
    return payments


@router.get("/checkout", response_class=HTMLResponse)
async def serve_razorpay_checkout(
    plan_id: str = Query(..., description="Target Subscription Plan ID"),
    order_id: Optional[str] = Query(None, description="Razorpay Order ID"),
    coupon_code: Optional[str] = Query(None, description="Promotional Coupon Code"),
    db: AsyncSession = Depends(get_db),
):
    """
    Redirects to the Next.js portal checkout or serves an XSS-safe Razorpay page without reflecting JWTs.
    """
    if settings.ENVIRONMENT == "production":
        query_params = {"plan_id": plan_id}
        if order_id:
            query_params["order_id"] = order_id
        if coupon_code:
            query_params["coupon"] = coupon_code
        return RedirectResponse(
            url=f"{settings.FRONTEND_URL}/pricing?{urlencode(query_params)}",
            status_code=status.HTTP_307_TEMPORARY_REDIRECT,
        )

    from app.services.promo_service import PromoService

    plan = await SubscriptionService.get_plan_by_id(db, plan_id)
    if not plan:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plan not found")

    order_id = order_id or f"order_{uuid.uuid4().hex[:14]}"
    key_id = settings.RAZORPAY_KEY_ID or "rzp_test_fastac_sandbox"
    is_sandbox = settings.ENVIRONMENT == "test" or (
        settings.ENVIRONMENT != "production"
        and (
            not settings.RAZORPAY_KEY_ID
            or settings.RAZORPAY_KEY_ID.startswith("rzp_test_fastac_sandbox")
        )
    )

    plan_price_rupees = max(1, plan.price // 100)
    anchor_price = plan_price_rupees
    final_price_paise = plan.price
    coupon_msg = ""
    if coupon_code:
        try:
            promo_model = await PromoService.get_promo_model(db, coupon_code)
            val = PromoService.validate_code(coupon_code, plan.price, promo_model=promo_model, target_plan_id=plan.id)
            final_price_paise = val["final_price"]
            safe_code = html.escape(str(val["code"]))
            safe_pct = html.escape(str(val["discount_percent"]))
            coupon_msg = f'<div class="text-[11px] font-bold text-emerald-400 bg-emerald-950/40 border border-emerald-500/30 px-2 py-1 rounded">Promo {safe_code} applied: {safe_pct}% OFF</div>'
        except Exception:
            pass

    currency_sym = "₹" if (plan.currency or "INR").upper() == "INR" else f"{plan.currency} "
    price_display = html.escape(f"{currency_sym}{final_price_paise / 100:.0f}")
    anchor_display = html.escape(f"{currency_sym}{anchor_price}")
    safe_plan_name = html.escape(plan.name)
    safe_plan_desc = html.escape(plan.description)
    safe_usage_limit = html.escape(str(plan.ai_usage_limit))
    safe_device_limit = html.escape(str(plan.device_limit))
    safe_session_limit = html.escape(str(plan.concurrent_session_limit))
    interval_label = (
        "7-Day Pass" if (plan.billing_interval or "").upper() == "WEEK"
        else "30-Day Pass" if (plan.billing_interval or "").upper() == "MONTH"
        else "24-Hour Pass"
    )
    safe_pass_subtitle = html.escape(
        f"{interval_label} • {plan.device_limit} Registered Device{'s' if plan.device_limit != 1 else ''}"
    )

    checkout_cfg = {
        "orderId": order_id,
        "planId": plan.id,
        "keyId": key_id,
        "amount": final_price_paise,
        "planName": plan.name,
        "isSandbox": is_sandbox,
        "pricingUrl": f"{settings.FRONTEND_URL}/pricing?{urlencode({'plan_id': plan.id})}",
    }
    safe_cfg_json = json.dumps(checkout_cfg).replace("</", "<\\/")

    sandbox_html = ""
    if is_sandbox and settings.ENVIRONMENT == "test":
        sandbox_html = """
      <div class="pt-2 border-t border-slate-800/60 flex flex-col gap-1.5">
        <span class="text-[10px] text-slate-500 text-center uppercase tracking-wider">Test Sandbox Mode</span>
        <button id="sandboxPayBtn" class="w-full py-2 bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/30 rounded-xl font-semibold text-xs transition-colors cursor-pointer">
          Simulate Successful Test Payment
        </button>
      </div>
        """

    html_doc = f"""<!DOCTYPE html>
<html lang="en" class="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>FastAC — Secure Checkout ({safe_plan_name})</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
</head>
<body class="min-h-screen bg-[#070b14] text-slate-100 font-sans flex items-center justify-center p-4">
  <div class="w-full max-w-md bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-2xl backdrop-blur-xl flex flex-col gap-5">
    <div class="flex items-center gap-3">
      <div class="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 to-purple-600 flex items-center justify-center font-bold text-lg text-white shadow-md shadow-indigo-500/30">
        ⚡
      </div>
      <div>
        <h1 class="text-base font-bold text-white">FastAC Subscription</h1>
        <p class="text-xs text-slate-400">Secure Razorpay Payment Gateway</p>
      </div>
    </div>

    <div class="p-4 bg-slate-950/70 border border-slate-800 rounded-xl flex flex-col gap-2">
      <div class="flex items-center justify-between">
        <div>
          <span class="font-semibold text-slate-200 text-sm block">{safe_plan_name}</span>
          <span class="text-[10px] text-slate-400 font-bold">{safe_pass_subtitle}</span>
        </div>
        <div class="text-right">
          <span class="text-xs text-slate-500 line-through mr-1.5">{anchor_display}</span>
          <span class="text-lg font-bold text-emerald-400">{price_display}</span>
        </div>
      </div>
      {coupon_msg}
      <p class="text-xs text-slate-400">{safe_plan_desc}</p>
      <div class="pt-2 border-t border-slate-800/80 grid grid-cols-2 gap-1.5 text-[11px] text-slate-300">
        <span>⚡ {safe_usage_limit} AI Requests / day</span>
        <span>📱 {safe_device_limit} Device Sync</span>
        <span>🔒 {safe_session_limit} Concurrent Session</span>
        <span>✨ All AI Capabilities</span>
      </div>
    </div>

    <div id="checkoutStatus" class="flex flex-col gap-3">
      <button id="payBtn" class="w-full py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold text-sm shadow-lg shadow-indigo-600/30 transition-all cursor-pointer flex items-center justify-center gap-2">
        <span>Pay {price_display} with Razorpay</span>
      </button>
      {sandbox_html}
    </div>

    <div id="successCard" class="hidden p-5 bg-emerald-950/30 border border-emerald-500/50 rounded-xl text-center flex flex-col items-center gap-2.5">
      <div class="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-2xl font-bold">✓</div>
      <h2 class="text-base font-bold text-emerald-300">Subscription Activated!</h2>
      <p class="text-xs text-slate-300">Your account has been upgraded to <strong>{safe_plan_name}</strong>. You can now close this tab and continue using FastAC.</p>
      <button id="closeTabBtn" class="mt-2 px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-lg font-semibold transition-colors">
        Close Tab
      </button>
    </div>

    <div id="errorCard" class="hidden p-3 bg-red-950/40 border border-red-500/40 rounded-xl text-xs text-red-300 text-center"></div>

    <p class="text-[11px] text-slate-500 text-center">
      Payments processed via 256-bit encrypted SSL on Razorpay. Supports UPI, Cards, NetBanking, and Wallets.
    </p>
  </div>

  <script type="application/json" id="fastac-checkout-cfg">{safe_cfg_json}</script>
  <script>
    const cfg = JSON.parse(document.getElementById('fastac-checkout-cfg').textContent);

    function showSuccess() {{
      document.getElementById('checkoutStatus').classList.add('hidden');
      document.getElementById('errorCard').classList.add('hidden');
      document.getElementById('successCard').classList.remove('hidden');
    }}

    function showError(msg) {{
      const el = document.getElementById('errorCard');
      el.textContent = msg;
      el.classList.remove('hidden');
    }}

    async function verifySignature(paymentId, signature) {{
      try {{
        const token = localStorage.getItem('fastac_web_token') || '';
        const headers = {{ 'Content-Type': 'application/json' }};
        if (token) headers['Authorization'] = 'Bearer ' + token;

        const res = await fetch('/api/payments/verify', {{
          method: 'POST',
          headers,
          body: JSON.stringify({{
            razorpay_order_id: cfg.orderId,
            razorpay_payment_id: paymentId,
            razorpay_signature: signature,
            plan_id: cfg.planId
          }})
        }});

        const data = await res.json();
        if (res.ok) {{
          showSuccess();
        }} else {{
          showError(data.detail || 'Payment verification failed. Please complete checkout in the portal.');
        }}
      }} catch (err) {{
        showError('Network error connecting to verification server: ' + err.message);
      }}
    }}

    function launchRazorpay() {{
      if (typeof Razorpay === 'undefined') {{
        showError('Razorpay SDK failed to load. Check your internet connection.');
        return;
      }}

      const options = {{
        key: cfg.keyId,
        amount: cfg.amount,
        currency: "INR",
        name: "FastAC",
        description: cfg.planName + " Subscription",
        order_id: cfg.orderId,
        theme: {{ color: "#4f46e5" }},
        handler: function (response) {{
          verifySignature(response.razorpay_payment_id, response.razorpay_signature);
        }}
      }};

      const rzp = new Razorpay(options);
      rzp.on('payment.failed', function (response) {{
        showError('Payment failed: ' + (response.error.description || 'Transaction declined.'));
      }});
      rzp.open();
    }}

    document.getElementById('payBtn')?.addEventListener('click', launchRazorpay);
    document.getElementById('closeTabBtn')?.addEventListener('click', () => window.close());
    document.getElementById('sandboxPayBtn')?.addEventListener('click', () => {{
      const fakePayId = "pay_sandbox_" + Math.random().toString(36).substring(2, 9);
      verifySignature(fakePayId, "sandbox_test_signature_valid");
    }});
  </script>
</body>
</html>"""
    csp_header = "; ".join([
        "default-src 'self'",
        "base-uri 'self'",
        "object-src 'none'",
        "frame-ancestors 'none'",
        "script-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com https://checkout.razorpay.com",
        "style-src 'self' 'unsafe-inline' https:",
        "img-src 'self' data: https:",
        "frame-src https://api.razorpay.com https://checkout.razorpay.com",
        "connect-src 'self' https:",
    ])
    return HTMLResponse(
        content=html_doc,
        headers={
            "Content-Security-Policy": csp_header,
            "X-Frame-Options": "DENY",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
        },
    )
