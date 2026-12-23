"use client";

import styles from "@/components/landing/studio.module.css";
import pricing from "@/components/public/pricing.module.css";
import { editorial } from "@/components/public/editorial";
import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Check, Loader2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  paymentsApi,
  subscriptionApi,
  interactionApi,
  ApiError,
  type PersonalOffer,
  type TopupConfig,
  type TopupPack,
  SubscriptionSummary,
  parseErrorMessage,
  PLAN_FREE,
  PLAN_CORE_PASS,
  PLAN_AUTOPILOT_PASS,
} from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { clearTicket, pendingTicket } from "@/lib/offer-ticket";
import { toast } from "sonner";


const defaults = [
  { id: PLAN_FREE, name: "Free", price: 0, duration: "Always free", solves: 3, devices: 1, tier: "Standard", action: "Create account", features: ["Code templates", "Copy and paste solutions"] },
  { id: PLAN_CORE_PASS, name: "Core", price: 21, duration: "24 hours", solves: 25, devices: 1, tier: "High", action: "Unlock 24h Pass", features: ["Insert code into Monaco", "Debug and optimize code"] },
  { id: PLAN_AUTOPILOT_PASS, name: "AutoPilot", price: 61, duration: "7 days", solves: 200, devices: 3, tier: "Max", action: "Unlock AutoPilot", features: ["Everything in Core", "Multi-file projects"] },
];
interface PricingTableProps {
  landing?: boolean;
  headingLevel?: "h1" | "h2";
  currentSub?: SubscriptionSummary | null;
  onSuccess?: () => void;
  initialCoupon?: string;
  initialPlanId?: string;
  autoCheckout?: boolean;
}

interface SandboxOrder {
  orderId: string;
  planId: string;
  planName: string;
  amount: number;
  currency: string;
  keyId?: string;
}

function loadRazorpayScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") return resolve(false);
    if ((window as any).Razorpay) return resolve(true);

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      if (existing.dataset.loaded === "true") {
        return resolve(Boolean((window as any).Razorpay));
      }
      if (existing.dataset.failed === "true") {
        existing.remove();
      } else {
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          resolve(ok && Boolean((window as any).Razorpay));
        };
        existing.addEventListener("load", () => finish(true), { once: true });
        existing.addEventListener("error", () => finish(false), { once: true });
        setTimeout(() => finish(Boolean((window as any).Razorpay)), 6000);
        return;
      }
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    const timeout = window.setTimeout(() => {
      script.dataset.failed = "true";
      script.remove();
      resolve(false);
    }, 12000);
    script.onload = () => {
      clearTimeout(timeout);
      script.dataset.loaded = "true";
      resolve(true);
    };
    script.onerror = () => {
      clearTimeout(timeout);
      script.dataset.failed = "true";
      resolve(false);
    };
    document.body.appendChild(script);
  });
}

export function PricingTable({
  landing = false,
  headingLevel: Heading = "h2",
  currentSub: providedSub,
  onSuccess,
  initialCoupon,
  initialPlanId,
  autoCheckout = false,
}: PricingTableProps) {
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const [snapshot, setSnapshot] = useState<{ uid: string; sub: SubscriptionSummary }>();
  const [personal, setPersonal] = useState<{ uid: string; offer: PersonalOffer | null }>();
  const [couponInput, setCouponInput] = useState<{ uid?: string; value: string } | null>(null);
  const [checking, setChecking] = useState<string>();
  const [offerError, setOfferError] = useState<string>();
  const [guestOffer, setGuestOffer] = useState(false);
  const uid = user?.id;
  const [catalog, setCatalog] = useState<Awaited<ReturnType<typeof subscriptionApi.getPlans>>>();
  const [topups, setTopups] = useState<TopupConfig>({ enabled: false, packs: [] });
  useEffect(() => {
    let live = true;
    async function loadPlans() {
      try {
        const [prices, boost] = await Promise.all([
          subscriptionApi.getPlans(),
          paymentsApi.getTopups().catch(() => null),
        ]);
        if (live && Array.isArray(prices)) setCatalog(prices);
        if (live && boost) setTopups(boost);
      } catch { /* The server also verifies the price at checkout. */ }
    }
    void loadPlans();
    window.addEventListener("focus", loadPlans);
    return () => { live = false; window.removeEventListener("focus", loadPlans); };
  }, []);
  const plans = defaults.map(plan => {
    const row = catalog?.find(item => item.id === plan.id);
    const permissions = row?.feature_entitlements;
    const features = !permissions || plan.id === PLAN_FREE ? plan.features : [
      ...(permissions.includes("autopilot") ? ["Automatic edits"] :
        permissions.includes("one_click_insert") ? ["Insert code into Monaco"] : []),
      ...(permissions.includes("fix") && permissions.includes("optimize") ? ["Debug and optimize code"] :
        permissions.includes("fix") ? ["Debug code"] : permissions.includes("optimize") ? ["Optimize code"] : []),
      ...(permissions.includes("project_intelligence") ? ["Multi-file projects"] : []),
    ];
    return {
      ...plan, features, price: row ? row.price / 100 : plan.price, available: !catalog || !!row?.active,
      solves: row?.ai_usage_limit ?? plan.solves, devices: row?.device_limit ?? plan.devices,
      permissions: row?.feature_entitlements
    };
  });
  const currentSub = providedSub ?? (snapshot && snapshot.uid === uid ? snapshot.sub : null);
  const offer = personal && personal.uid === uid ? personal.offer : null;
  useEffect(() => {
    if (isLoading) return;
    let live = true;
    async function refresh() {
      if (!uid || providedSub) return;
      try {
        const sub = await subscriptionApi.getMySubscription();
        if (live) setSnapshot({ uid, sub });
      } catch {
        if (live) setSnapshot(undefined);
      }
    }
    function revealOffer() {
      window.setTimeout(() => {
        if (live) document.getElementById("passes")?.scrollIntoView();
      }, 950);
    }
    let sequence = 0;
    async function loadOffer() {
      const seq = ++sequence;
      const ticket = pendingTicket(uid);
      if (!uid) {
        setGuestOffer(!!ticket);
        if (ticket) revealOffer();
        return;
      }
      try {
        const { offer: result } = await interactionApi.offer(ticket);
        if (!live || seq !== sequence) return;
        setOfferError(undefined);
        setPersonal({ uid, offer: result });
        if (ticket) {
          clearTicket(ticket, uid);
          setCouponInput(null);
          toast(result ? "You unlocked 50% off one pass!" : "This account has already used its offer.");
          revealOffer();
        }
      } catch (error) {
        if (!live || seq !== sequence) return;
        if (error instanceof ApiError && [400, 409].includes(error.status) && ticket) {
          clearTicket(ticket, uid);
          toast.error("This offer link has expired or was already claimed. Checking your saved offer.");
          if (live) void loadOffer();
          return;
        }
        setOfferError(uid);
      }
    }
    void refresh();
    void loadOffer();
    const timer = uid && !providedSub ? window.setInterval(refresh, 60000) : undefined;
    function refocus() { void refresh(); void loadOffer(); }
    window.addEventListener("focus", refocus);
    window.addEventListener("fastac:offer", loadOffer);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", refocus);
      window.removeEventListener("fastac:offer", loadOffer);
    };
  }, [uid, providedSub, isLoading]);

  const couponCode = (couponInput && couponInput.uid === uid ? couponInput.value : null)
    ?? offer?.code ?? initialCoupon?.toUpperCase() ?? "";
  const applied = offer && couponCode.trim() === offer.code ? offer : null;
  function originalPaise(plan: typeof plans[number]) {
    const reserved = applied?.plan === plan.id ? applied.original_price_paise : undefined;
    return reserved ?? Math.round(plan.price * 100);
  }
  function price(plan: typeof plans[number]) {
    if (!applied || plan.price <= 0 || (applied.plan && applied.plan !== plan.id)) return plan.price;
    return (Math.ceil(originalPaise(plan) / 2) / 100).toFixed(2);
  }
  const setCouponCode = (value: string) => setCouponInput({ uid, value });
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);

  const [sandboxOrder, setSandboxOrder] = useState<SandboxOrder | null>(null);
  const [isSimulatingPayment, setIsSimulatingPayment] = useState(false);
  async function checkBeforeRetry(orderId: string) {
    setChecking(uid);
    try {
      const { status } = await paymentsApi.check(orderId);
      if (status === "ACTIVE") {
        window.location.reload();
      } else if (status === "UNPAID") {
        setChecking(undefined);
        return true;
      } else if (status === "REFUNDED" || status === "PREVIOUS") {
        setChecking(undefined);
        window.dispatchEvent(new Event("fastac:offer"));
        toast.info("This order is closed. Check your billing history.");
      }
    } catch {
      // Leave the Billing link visible while the gateway is unavailable.
    }
    return false;
  }
  const handleCheckout = async (plan: typeof plans[number]) => {
    const planId = plan.id;
    if (!user) {
      toast.info("Please sign in or create an account to unlock this pass.");
      router.push(`/login?redirect=${encodeURIComponent("/pricing?plan_id=" + encodeURIComponent(planId))}`);
      return;
    }

    try {
      setLoadingPlan(planId);
      const planName = plan.name + " pass";

      if (applied && applied.plan && applied.plan !== plan.id) throw new Error("Resume your original discounted checkout or clear the offer.");
      const order = await paymentsApi.createOrder(
        planId,
        couponCode.trim() || undefined
      );

      const displayedPaise = originalPaise(plan);
      if (order.plan_id !== planId || order.currency !== "INR" ||
        !Number.isSafeInteger(order.amount) || order.amount <= 0 ||
        !Number.isSafeInteger(order.discount_amount) || order.discount_amount < 0 ||
        order.amount + order.discount_amount !== displayedPaise ||
        (applied && order.amount !== Math.round(Number(price(plan)) * 100))) {
        throw new Error("The order differs from the displayed price or plan. Refresh pricing before continuing.");
      }

      if (applied && uid) {
        setPersonal({ uid, offer: { ...applied, plan: plan.id, original_price_paise: displayedPaise } });
      }
      const isPlaceholderKey =
        !order.key_id ||
        order.key_id.startsWith("rzp_test_your_") ||
        order.key_id.startsWith("rzp_test_fastac_sandbox") ||
        order.key_id.includes("placeholder");
      const isSandboxAllowed = isPlaceholderKey && process.env.NODE_ENV !== "production";



      if (isSandboxAllowed) {
        setSandboxOrder({
          orderId: order.order_id,
          planId,
          planName,
          amount: order.amount,
          currency: order.currency,
          keyId: order.key_id,
        });
        return;
      }

      if (isPlaceholderKey) throw new Error("Checkout is unavailable. Please try again later.");
      if (order.resumed && !(await checkBeforeRetry(order.order_id))) return;
      const scriptReady = await loadRazorpayScript();
      if (!scriptReady || !(window as any).Razorpay) {
        toast.error(
          "Razorpay checkout script could not load. Please disable adblockers for checkout.razorpay.com and retry."
        );
        return;
      }

      const options = {
        key: order.key_id,
        amount: order.amount,
        currency: order.currency,
        name: "FastAC",
        description: `Unlock ${planName}`,
        order_id: order.order_id,
        prefill: {
          name: user.display_name || "",
          email: user.email || "",
        },
        theme: {
          color: "#6366f1",
        },
        modal: {
          ondismiss: function () {
            toast.info(applied ? "Checkout closed. Your discount is saved for this pass." : "Checkout closed.");
          },
        },
        handler: async function (response: any) {
          try {
            if (response.razorpay_order_id !== order.order_id) {
              throw new Error("Order reference mismatch. Contact support before retrying.");
            }
            const verified = await paymentsApi.verify({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              plan_id: planId,
            });
            if (!verified.success) throw new Error("Payment verification is incomplete. Check billing before retrying.");
            toast.success(
              `Payment verified! Your ${planName} is active across all devices.`
            );
            if (onSuccess) onSuccess();
            window.location.reload();
          } catch {
            await checkBeforeRetry(order.order_id);
            setChecking(uid);
          }
        },
      };

      try {
        const rzp = new (window as any).Razorpay(options);
        rzp.on("payment.failed", function (resp: any) {
          const err = resp?.error || {};
          toast.error(
            applied ? "Payment failed. Your discount is saved. If debited, check Billing before retrying." :
              err.description || "Payment failed. If debited, check Billing before retrying."
          );
        });
        rzp.open();
      } catch {
        toast.error("Unable to open checkout. Please retry.");
      }
    } catch (err) {
      const msg = parseErrorMessage(err, "Failed to initiate pass checkout.");
      if (couponCode.trim() && msg.toLowerCase().includes("100% free pass")) {
        try {
          const redeemRes = await subscriptionApi.redeemPromo(couponCode.trim(), planId);
          toast.success(redeemRes.message || "Promotional pass activated!");
          if (onSuccess) onSuccess();
          window.location.reload();
          return;
        } catch (redeemErr) {
          toast.error(parseErrorMessage(redeemErr, "Failed to redeem promotional pass."));
          return;
        }
      }
      toast.error(msg);
    } finally {
      setLoadingPlan(null);
    }
  };



  const handleSandboxSimulate = async () => {
    if (!sandboxOrder) return;
    setIsSimulatingPayment(true);
    try {
      await paymentsApi.verify({
        razorpay_order_id: sandboxOrder.orderId,
        razorpay_payment_id: `pay_sandbox_${Math.random()
          .toString(36)
          .substring(2, 10)}`,
        razorpay_signature: "sandbox_test_signature_valid",
        plan_id: sandboxOrder.planId,
      });
      toast.success(
        `Sandbox Payment Verified! Your ${sandboxOrder.planName} has been activated.`
      );
      setSandboxOrder(null);
      if (onSuccess) onSuccess();
      window.location.reload();
    } catch (err) {
      toast.error(parseErrorMessage(err, "Sandbox activation failed."));
    } finally {
      setIsSimulatingPayment(false);
    }
  };

  const handleTopupCheckout = async (pack: TopupPack) => {
    const planId = `TOPUP:${pack.id}`;
    if (!user) {
      toast.info("Please sign in to buy a boost pack.");
      router.push(`/login?redirect=${encodeURIComponent("/pricing")}`);
      return;
    }
    try {
      setLoadingPlan(planId);
      const order = await paymentsApi.createOrder(planId);
      if (order.plan_id !== planId || order.currency !== "INR" || order.amount !== pack.price_paise || order.discount_amount !== 0) {
        throw new Error("The order differs from the displayed boost pack price. Refresh and retry.");
      }
      const isPlaceholderKey =
        !order.key_id ||
        order.key_id.startsWith("rzp_test_your_") ||
        order.key_id.startsWith("rzp_test_fastac_sandbox") ||
        order.key_id.includes("placeholder");
      if (isPlaceholderKey && process.env.NODE_ENV !== "production") {
        setSandboxOrder({
          orderId: order.order_id,
          planId,
          planName: `${pack.name} (+${pack.requests} requests)`,
          amount: order.amount,
          currency: order.currency,
          keyId: order.key_id,
        });
        return;
      }
      if (isPlaceholderKey) throw new Error("Checkout is unavailable. Please try again later.");
      if (order.resumed && !(await checkBeforeRetry(order.order_id))) return;
      const scriptReady = await loadRazorpayScript();
      if (!scriptReady || !(window as any).Razorpay) {
        toast.error("Razorpay checkout script could not load. Please disable adblockers and retry.");
        return;
      }
      const rzp = new (window as any).Razorpay({
        key: order.key_id,
        amount: order.amount,
        currency: order.currency,
        name: "FastAC",
        description: `${pack.name} (+${pack.requests} requests)`,
        order_id: order.order_id,
        prefill: { name: user.display_name || "", email: user.email || "" },
        theme: { color: "#6366f1" },
        handler: async (response: any) => {
          try {
            if (response.razorpay_order_id !== order.order_id) {
              throw new Error("Order reference mismatch.");
            }
            const verified = await paymentsApi.verify({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              plan_id: planId,
            });
            if (!verified.success) throw new Error("Payment verification incomplete.");
            toast.success(`${pack.name} added to your credit balance.`);
            if (onSuccess) onSuccess();
            window.location.reload();
          } catch {
            await checkBeforeRetry(order.order_id);
            setChecking(uid);
          }
        },
      });
      rzp.open();
    } catch (err) {
      toast.error(parseErrorMessage(err, "Failed to initiate boost pack checkout."));
    } finally {
      setLoadingPlan(null);
    }
  };

  const selectedPlan = plans.find(plan => plan.id === initialPlanId && plan.price > 0);

  const coupon = (
    <div className="flex flex-wrap items-center justify-between gap-3">
      {selectedPlan && <p role="status" className="text-sm">
        You selected the {selectedPlan.name} pass. {autoCheckout && "Review the price before continuing."}
      </p>}
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="coupon" className="text-sm font-medium">Coupon code</label>
        <Input type="text" id="coupon" className="w-44" autoComplete="off" placeholder="Optional" value={couponCode} onChange={e => setCouponCode(e.target.value.toUpperCase())} />
        {couponCode && <Button variant="ghost" onClick={() => setCouponCode("")}>Clear</Button>}
      </div>
    </div>
  );

  return (
    <div className={landing ? pricing.plans : "space-y-6"}>
      {landing && (
        <div className={pricing.intro}>
          <div>
            <Heading>Plans and <em className={editorial.className}>pricing</em></Heading>
            <p>Start free or buy a one-time pass. No automatic renewals.</p>
          </div>
          <div className={pricing.coupon}>{coupon}</div>
        </div>
      )}
      {guestOffer && !uid && <Link className="block rounded-2xl bg-accent p-5 text-center font-medium text-primary" href="/login?redirect=%2Fpricing">
        You found a surprise! <span className="underline underline-offset-4">Sign in</span> on this browser within two hours to save 50% on one pass.
      </Link>}
      {uid && checking === uid && <p role="status" className="rounded-xl border p-4 text-sm">
        Payment needs confirmation. If you were debited, don’t pay again.{" "}
        <Link className="underline" href="/dashboard/billing">Check payment in Billing</Link>
      </p>}
      {uid && offerError === uid && <p role="alert" className="rounded-xl border p-4 text-sm">
        We couldn’t check for a saved discount.{" "}
        <button type="button" className="underline" onClick={() => window.dispatchEvent(new Event("fastac:offer"))}>Retry</button>
      </p>}
      {applied && <p role="status" className="rounded-2xl bg-accent p-4 text-center font-medium text-primary">
        50% off one pass · {applied.plan ? "Resume your checkout at its original price." : "Starting checkout reserves this offer for that pass."}
      </p>}
      {currentSub && currentSub.plan_id !== PLAN_FREE && <p className="text-center text-sm">
        {currentSub.plan_name} · {currentSub.remaining_quota_today} of {currentSub.ai_usage_limit} requests left
        {(currentSub.credit_balance ?? 0) > 0 && <> · +{currentSub.credit_balance} boost</>}
        {currentSub.current_period_end && <> · Expires {new Date(currentSub.current_period_end).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST</>}
        <Link href="/dashboard/subscription" className="ml-3 underline">Manage pass</Link>
      </p>}
      {currentSub && currentSub.plan_id === PLAN_FREE && (currentSub.credit_balance ?? 0) > 0 && (
        <p className="text-center text-sm text-muted-foreground">
          You have {currentSub.credit_balance} paused boost credits. Activate Core or AutoPilot to use them.
        </p>
      )}
      {!landing && coupon}
      {currentSub && currentSub.plan_id !== PLAN_FREE && (
        <p className="text-center text-sm text-muted-foreground">
          Extending adds time to your pass. Switching replaces it immediately and converts remaining paid time
          to credit at the new rate, up to one additional pass.
        </p>
      )}
      <div className={landing ? pricing.options : "grid gap-4 md:grid-cols-3"}>
        {plans.map(plan => {
          const active = currentSub?.status === "ACTIVE" && (currentSub.plan_id === plan.id || (plan.id === PLAN_FREE && currentSub.plan_id === "FREE"));
          return (
            <article data-selected={selectedPlan?.id === plan.id} data-featured={landing && plan.id === PLAN_AUTOPILOT_PASS} key={plan.id} className={`flex min-w-0 flex-col rounded-xl border bg-card p-5 lg:p-6 ${selectedPlan?.id === plan.id ? "border-primary" : ""}`}>
              {landing && plan.id === PLAN_AUTOPILOT_PASS && !active && (
                <svg className={pricing.traces} viewBox="0 0 128 88" fill="none" stroke="currentColor" aria-hidden>
                  <path d="M128 16H77L45 48H20M128 24H81L49 56H37M128 32H85L53 64H6M128 40H89L65 64V88M128 48H93L73 68V88" />
                  <circle cx="17" cy="48" r="3" />
                  <circle cx="34" cy="56" r="3" />
                  <circle cx="3" cy="64" r="3" />
                </svg>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xl font-semibold tracking-tight">
                  {plan.name}
                </h3>
                {active && <span className={landing ? pricing.current : "text-sm font-medium text-primary"}>Current plan</span>}
              </div>
              <p className={landing ? pricing.price : "mt-5 flex flex-wrap items-baseline gap-2"}>
                <span key={price(plan)} className={`text-4xl font-semibold tracking-tight ${price(plan) !== plan.price ? styles.priceDrop : ""}`}><span>₹</span>{price(plan)}</span>
                {price(plan) !== plan.price && <del className="text-muted-foreground">₹{originalPaise(plan) / 100}</del>}
                <span className="text-sm text-muted-foreground">{landing && plan.price > 0 ? "for " : ""}{plan.duration}</span>
              </p>
              <ul className={landing ? pricing.benefits : "my-6 flex-1 space-y-3 border-t pt-5 text-sm leading-relaxed"}>
                {[plan.solves + (plan.id === PLAN_FREE ? " AI requests per day" : plan.id === PLAN_CORE_PASS ? " AI requests per pass" : " AI requests per 7-day pass"), plan.devices + (plan.devices === 1 ? " device" : " devices")].map((feature, index) => (
                  <li key={feature} className="flex gap-2">
                    {!landing && <Check aria-hidden className="mt-1 size-4 shrink-0 text-primary" />}
                    {index === 1 ? (
                      <span className={pricing.attributes}>
                        <span><span>{plan.tier}</span> reasoning</span>
                        <span>{feature}</span>
                      </span>
                    ) : feature}
                  </li>
                ))}
              </ul>
              <ul className={landing ? pricing.features : "mb-6 space-y-3 text-sm"}>
                {plan.features.map(feature => (
                  <li key={feature} className="flex gap-2">
                    <Check aria-hidden className="mt-1 size-4 shrink-0 text-primary" />
                    {feature}
                  </li>
                ))}
              </ul>
              {plan.price === 0 ? user ?
                <p className="grid h-11 place-items-center text-sm text-muted-foreground">Included with your account</p> :
                <Link className={buttonVariants({ variant: "outline", size: "lg" })} href="/register">Create account</Link>
                : <Button className="h-11" variant={selectedPlan && selectedPlan.id !== plan.id ? "outline" : "default"} disabled={!plan.available || isLoading || loadingPlan !== null || !!(uid && (checking === uid || personal?.uid !== uid || offerError === uid)) || !!(applied?.plan && applied.plan !== plan.id)} onClick={() => handleCheckout(plan)}>
                  {!plan.available ? "Unavailable" : loadingPlan === plan.id ? <><Loader2 className="animate-spin" />Preparing order…</> : (active ? "Extend " + plan.duration : plan.action) + " (₹" + price(plan) + ")"}
                </Button>}
            </article>
          )
        })}
      </div>
      {topups.enabled && topups.packs.length > 0 && (() => {
        const hasPaidPass = Boolean(currentSub && currentSub.status === "ACTIVE" && currentSub.plan_id !== PLAN_FREE);
        return (
          <section className="rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold">Emergency Boost Packs</h3>
                <p className="text-sm text-muted-foreground">
                  Available on active Core and AutoPilot passes. Used only after pass quota hits zero. Unused credits pause when your pass ends and unlock on your next paid pass. No coupons apply.
                </p>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {topups.packs.map((pack) => {
                const packPlanId = `TOPUP:${pack.id}`;
                return (
                  <div key={pack.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4">
                    <div>
                      <p className="font-semibold text-sm">{pack.name}</p>
                      <p className="text-xs text-muted-foreground">+{pack.requests} managed requests</p>
                    </div>
                    <Button
                      size="sm"
                      disabled={isLoading || loadingPlan !== null || (Boolean(uid) && !hasPaidPass)}
                      onClick={() => handleTopupCheckout(pack)}
                    >
                      {loadingPlan === packPlanId ? "Preparing…" : uid && !hasPaidPass ? "Paid pass required" : `₹${pack.price_paise / 100}`}
                    </Button>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })()}
      {!landing && <p className="text-center text-sm text-muted-foreground">
        Free resets at midnight IST. Core includes {plans.find(plan => plan.id === PLAN_CORE_PASS)?.solves} requests per 24-hour pass, and AutoPilot includes {plans.find(plan => plan.id === PLAN_AUTOPILOT_PASS)?.solves} per 7-day pass.
        Each successful managed AI step counts separately. One AI request can run at a time.
      </p>}
      <details>
        <summary className="py-3 text-sm font-medium text-primary">Compare all features</summary>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Feature</TableHead>
              {plans.map(plan => <TableHead key={plan.id}>{plan.name}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {[
              ["Access", ...plans.map(plan => plan.duration)],
              ["Price", ...plans.map(plan => "₹" + price(plan))],
              ["Reasoning tier", ...plans.map(plan => plan.tier)],
              ["AI requests", ...plans.map(plan => plan.solves + (plan.id === PLAN_FREE ? " per day" : plan.id === PLAN_CORE_PASS ? " per pass" : " per 7-day pass"))],
              ["Devices", ...plans.map(plan => String(plan.devices))],
              ["Editor workflow", ...plans.map(p => {
                if (p.permissions) return p.permissions.includes("autopilot") ? "Automatic edits"
                  : p.permissions.includes("one_click_insert") ? "Insert code" : "Clipboard";
                return p.id === PLAN_AUTOPILOT_PASS ? "Automatic edits" : p.price ? "Insert code" : "Clipboard";
              })],
              ["Debugging and optimization", ...plans.map(p => (p.permissions ? p.permissions.includes("fix") && p.permissions.includes("optimize") : p.price > 0) ? "Yes" : "No")],
              ["Multi-file projects", ...plans.map(p => (p.permissions?.includes("project_intelligence") ?? (p.id === PLAN_AUTOPILOT_PASS)) ? "Yes" : "No")],
              ["Auto-renewal", "No", "No", "No"],
            ].map(([feature, ...values]) => (
              <TableRow key={feature}>
                <TableHead scope="row">{feature}</TableHead>
                {values.map((value, i) => <TableCell key={plans[i].id}>{value}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </details>
      {landing && (
        <div className={pricing.terms}>
          <p>
            Free resets at midnight IST. Core covers the 24-hour pass, and AutoPilot covers the full 7-day pass.
            Each successful AI step counts separately. One request can run at a time.
          </p>
          <div>
            <Link href="/shipping">Delivery policy</Link>
            <Link href="/refund">Refund policy</Link>
          </div>
        </div>
      )}
      <Dialog open={!!sandboxOrder} onOpenChange={(open) => !open && setSandboxOrder(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Test checkout</DialogTitle>
            <DialogDescription>This local simulation activates the selected pass without charging a payment method.</DialogDescription>
          </DialogHeader>
          <div className="text-sm">
            <p>{sandboxOrder?.planName} · ₹{((sandboxOrder?.amount ?? 0) / 100).toFixed(2)}</p>
            <p className="mt-2 font-mono text-sm text-muted-foreground">{sandboxOrder?.orderId}</p>
          </div>
          <Button onClick={handleSandboxSimulate} disabled={isSimulatingPayment}>
            {isSimulatingPayment ? "Verifying…" : "Simulate payment"}
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
