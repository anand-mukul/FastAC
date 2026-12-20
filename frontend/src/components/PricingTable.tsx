"use client";

import React, { useState } from "react";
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
  SubscriptionSummary,
  parseErrorMessage,
  PLAN_FREE,
  PLAN_CORE_PASS,
  PLAN_AUTOPILOT_PASS,
} from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { toast } from "sonner";


const plans = [
  {id: PLAN_FREE, name:"Free", price:0, duration:"Always free", solves:5, devices:1, action:"Create account", features:["Code templates", "Copy and paste solutions"]},
  {id: PLAN_CORE_PASS, name:"Core", price:21, duration:"24 hours", solves:25, devices:1, action:"Unlock 24h Pass", features:["Insert code into Monaco", "Debug and optimize code"]},
  {id: PLAN_AUTOPILOT_PASS, name:"AutoPilot", price:61, duration:"7 days", solves:100, devices:3, action:"Unlock AutoPilot", features:["Everything in Core", "Multi-file projects and personal API keys"]},
];
interface PricingTableProps {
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
    script.onload = () => {
      script.dataset.loaded = "true";
      resolve(true);
    };
    script.onerror = () => {
      script.dataset.failed = "true";
      resolve(false);
    };
    document.body.appendChild(script);
  });
}

export function PricingTable({
  currentSub,
  onSuccess,
  initialCoupon,
  initialPlanId,
  autoCheckout = false,
}: PricingTableProps) {
  const router = useRouter();
  const { user } = useAuth();
  const [couponInput, setCouponInput] = useState<string | null>(null);
  const couponCode = couponInput ?? (initialCoupon ? initialCoupon.toUpperCase() : "");
  const setCouponCode = (val: string) => setCouponInput(val);
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);

  const [sandboxOrder, setSandboxOrder] = useState<SandboxOrder | null>(null);
  const [isSimulatingPayment, setIsSimulatingPayment] = useState(false);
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

      const order = await paymentsApi.createOrder(
        planId,
        couponCode.trim() || undefined
      );

      const displayedPaise = plan.price * 100;
      if (order.plan_id !== planId || order.currency !== "INR" ||
          !Number.isSafeInteger(order.amount) || order.amount <= 0 ||
          !Number.isSafeInteger(order.discount_amount) || order.discount_amount < 0 ||
          order.amount + order.discount_amount !== displayedPaise) {
        throw new Error("The order differs from the displayed price or plan. Refresh pricing before continuing.");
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
            toast.info("Checkout dismissed.");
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
          } catch (verifyErr) {
            toast.error(
              parseErrorMessage(
                verifyErr,
                "Payment verification failed. Please contact FastAC support."
              )
            );
          }
        },
      };

      try {
        const rzp = new (window as any).Razorpay(options);
        rzp.on("payment.failed", function (resp: any) {
          const err = resp?.error || {};
          toast.error(
            err.description || "Payment was declined or failed. Please try another payment method."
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

  const selectedPlan = plans.find(plan=>plan.id === initialPlanId && plan.price > 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {selectedPlan && <p role="status" className="text-sm">
          You selected the {selectedPlan.name} pass. {autoCheckout && "Review the price before continuing."}
        </p>}
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="coupon" className="text-sm font-medium">Coupon code</label>
          <Input type="text" id="coupon" className="w-44" autoComplete="off" placeholder="Optional" value={couponCode} onChange={e => setCouponCode(e.target.value.toUpperCase())}/>
          {couponCode && <Button variant="ghost" onClick={()=>setCouponCode("")}>Clear</Button>}
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {plans.map(plan => {
          const active = currentSub?.status === "ACTIVE" && (currentSub.plan_id === plan.id || (plan.id === PLAN_FREE && currentSub.plan_id === "FREE"));
          return (
            <article key={plan.id} className={`flex min-w-0 flex-col rounded-xl border bg-card p-5 lg:p-6 ${selectedPlan?.id === plan.id ? "border-primary" : ""}`}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xl font-semibold tracking-tight">{plan.name}</h3>
                {active && <span className="text-sm font-medium text-primary">Current plan</span>}
              </div>
              <p className="mt-5 flex flex-wrap items-baseline gap-2">
                <span className="text-4xl font-semibold tracking-tight">₹{plan.price}</span>
                <span className="text-sm text-muted-foreground">{plan.duration}</span>
              </p>
              <ul className="my-6 flex-1 space-y-3 border-t pt-5 text-sm leading-relaxed">
                {[plan.solves+" solves per day", plan.devices+(plan.devices===1?" device":" devices"),...plan.features].map(feature=>(
                  <li key={feature} className="flex gap-2"><Check className="mt-1 size-4 shrink-0 text-primary"/>{feature}</li>
                ))}
              </ul>
              {plan.price === 0 ? user ?
                <p className="grid h-11 place-items-center text-sm text-muted-foreground">Included with your account</p> :
                <Link className={buttonVariants({variant:"outline",size:"lg"})} href="/register">Create account</Link>
              : <Button className="h-11" variant={selectedPlan && selectedPlan.id !== plan.id ? "outline" : "default"} disabled={loadingPlan !== null} onClick={()=>handleCheckout(plan)}>
                  {loadingPlan === plan.id ? <><Loader2 className="animate-spin"/>Preparing order…</> : plan.action+" (₹"+plan.price+")"}
                </Button>}
            </article>
          )
        })}
      </div>
      <details>
        <summary className="py-3 text-sm font-medium text-primary">Compare all features</summary>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Feature</TableHead>
              {plans.map(plan=><TableHead key={plan.id}>{plan.name}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {[
              ["Access",...plans.map(plan=>plan.duration)],
              ["Price",...plans.map(plan=>"₹"+plan.price)],
              ["Daily solves",...plans.map(plan=>String(plan.solves))],
              ["Devices",...plans.map(plan=>String(plan.devices))],
              ["Editor workflow","Clipboard","Insert code","Automatic edits"],
              ["Debugging and optimization","No","Yes","Yes"],
              ["Multi-file projects","No","No","Yes"],
              ["Personal API keys","No","No","Yes"],
              ["Auto-renewal","No","No","No"],
            ].map(([feature,...values])=>(
              <TableRow key={feature}>
                <TableHead scope="row">{feature}</TableHead>
                {values.map((value,i)=><TableCell key={plans[i].id}>{value}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </details>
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
