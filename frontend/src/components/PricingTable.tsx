"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Zap,
  Tag,
  ArrowRight,
  ShieldCheck,
  Loader2,
  Clock,
  Layers,
  ChevronDown,
  ChevronUp,
  Info,
} from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Separator } from "@/components/ui/separator";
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
  const [showComparison, setShowComparison] = useState(false);
  const [sandboxOrder, setSandboxOrder] = useState<SandboxOrder | null>(null);
  const [isSimulatingPayment, setIsSimulatingPayment] = useState(false);
  const autoLaunchedRef = useRef(false);

  useEffect(() => {
    loadRazorpayScript();
  }, []);

  const handleCheckout = async (planId: string) => {
    if (!user) {
      toast.info("Please sign in or create an account to unlock this pass.");
      router.push(`/login?redirect=${encodeURIComponent(window.location.pathname)}`);
      return;
    }

    try {
      setLoadingPlan(planId);
      const planName =
        planId === PLAN_CORE_PASS
          ? "24-Hour Sprint Pass"
          : "7-Day AutoPilot Pass";

      const order = await paymentsApi.createOrder(
        planId,
        couponCode.trim() || undefined
      );

      const isPlaceholderKey =
        !order.key_id ||
        order.key_id.startsWith("rzp_test_your_") ||
        order.key_id.startsWith("rzp_test_fastac_sandbox") ||
        order.key_id.includes("placeholder");
      const isSandboxAllowed = isPlaceholderKey && process.env.NODE_ENV !== "production";

      const scriptReady = await loadRazorpayScript();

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
            await paymentsApi.verify({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
              plan_id: planId,
            });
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
          console.warn("[FastAC] Razorpay payment.failed:", {
            code: err.code,
            source: err.source,
            step: err.step,
            reason: err.reason,
            description: err.description,
            order_id: err.metadata?.order_id,
            payment_id: err.metadata?.payment_id,
          });
          toast.error(
            err.description || "Payment was declined or failed. Please try another payment method."
          );
        });
        rzp.open();
      } catch (openErr) {
        console.warn("Razorpay open failed:", openErr);
        if (isSandboxAllowed) {
          setSandboxOrder({
            orderId: order.order_id,
            planId,
            planName,
            amount: order.amount,
            currency: order.currency,
            keyId: order.key_id,
          });
        } else {
          toast.error("Unable to open Razorpay checkout modal. Please retry.");
        }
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

  useEffect(() => {
    if (!autoCheckout || !initialPlanId || !user || autoLaunchedRef.current) return;
    if (initialPlanId === PLAN_CORE_PASS || initialPlanId === PLAN_AUTOPILOT_PASS) {
      autoLaunchedRef.current = true;
      void handleCheckout(initialPlanId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCheckout, initialPlanId, user]);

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

  const isCurrentPlan = (planId: string) => {
    if (!currentSub || (currentSub.status || "").toUpperCase() !== "ACTIVE") {
      return planId === PLAN_FREE;
    }
    const curId = (currentSub.plan_id || "").toUpperCase();
    if (planId === PLAN_CORE_PASS) {
      return curId === "PLAN_CORE_PASS";
    }
    if (planId === PLAN_AUTOPILOT_PASS) {
      return curId === "PLAN_AUTOPILOT_PASS";
    }
    if (planId === PLAN_FREE) {
      return curId === "FREE" || curId === "";
    }
    return curId === planId.toUpperCase();
  };

  return (
    <div className="w-full max-w-6xl mx-auto space-y-8 font-sans">
      {/* Top Controls: Guarantee Bar & Coupon Input using Component Library */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 w-full">
        <div className="flex items-center gap-2.5 text-xs text-zinc-400 bg-zinc-900/40 border border-zinc-800 px-3.5 py-2 rounded-lg">
          <ShieldCheck className="w-4 h-4 text-zinc-300 shrink-0" />
          <span>
            <strong className="text-foreground font-semibold">Transparent Sprint Passes:</strong> Pay only when you compete. Zero automated recurring debits.
          </span>
        </div>

        <div className="w-full sm:w-auto min-w-[280px] flex items-center gap-2">
          <div className="relative flex-1">
            <Tag className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="text"
              placeholder="COUPON CODE"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
              className="pl-8 text-xs font-mono uppercase placeholder:normal-case h-9 rounded-lg bg-card border-border"
            />
          </div>
          {couponCode && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setCouponCode("")}
              className="h-9 text-[10px] font-mono text-zinc-200 border-zinc-700 hover:bg-zinc-800 shrink-0"
            >
              Applied ✓
            </Button>
          )}
        </div>
      </div>

      {/* 3 Pricing Cards Grid using Shadcn Card */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full items-stretch">
        {/* Tier 1: Free Starter */}
        <Card className="flex flex-col justify-between border-border bg-card shadow-2xs transition-all hover:border-border/80">
          <div>
            <CardHeader className="space-y-3 pb-4">
              <div className="flex items-center justify-between h-7">
                <Badge variant="outline" className="font-mono text-[11px]">
                  Community Tier
                </Badge>
                {isCurrentPlan(PLAN_FREE) && (
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    Active Plan
                  </Badge>
                )}
              </div>
              <div className="h-14">
                <CardTitle className="text-xl font-bold tracking-tight">
                  Free Starter
                </CardTitle>
                <CardDescription className="text-xs mt-1 leading-relaxed">
                  Basic assistance for exploratory developers learning algorithms and contest formats.
                </CardDescription>
              </div>
            </CardHeader>

            <CardContent className="space-y-5 pt-0">
              {/* Price Container */}
              <div className="py-3 border-y border-border">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-4xl font-extrabold tracking-tight text-foreground tabular-nums">
                    ₹0
                  </span>
                  <span className="text-xs text-muted-foreground font-medium">/ forever</span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground font-mono">
                  <Check className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  <span>Free forever • No credit card required</span>
                </div>
              </div>

              {/* Quota Specification Block */}
              <div className="rounded-xl bg-muted/40 border border-border/60 p-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Daily Solve Quota:</span>
                  <span className="font-semibold text-foreground font-mono">5 Solves / day</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Device Quota:</span>
                  <span className="font-semibold text-foreground font-mono">1 Device</span>
                </div>
              </div>

              {/* Feature Checklist */}
              <ul className="space-y-3 text-xs pt-1">
                <li className="flex items-center gap-2.5 text-foreground">
                  <Check className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span>5 daily algorithmic solves</span>
                </li>
                <li className="flex items-center gap-2.5 text-foreground">
                  <Check className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span>Smart Clipboard with 1-click paste</span>
                </li>
                <li className="flex items-center gap-2.5 text-foreground">
                  <Check className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span>Standard C++, Java, Python templates</span>
                </li>
                <li className="flex items-center gap-2.5 text-foreground">
                  <Check className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span>1 paired Chromium extension device</span>
                </li>
                <li className="flex items-center gap-2.5 text-muted-foreground">
                  <span className="w-4 h-4 shrink-0 text-center font-mono leading-none">—</span>
                  <span>Optimizer &amp; Error Debugger locked</span>
                </li>
                <li className="flex items-center gap-2.5 text-muted-foreground">
                  <span className="w-4 h-4 shrink-0 text-center font-mono leading-none">—</span>
                  <span>Bring Your Own Key (BYOK) disabled</span>
                </li>
              </ul>
            </CardContent>
          </div>

          <CardFooter className="pt-4 border-t border-border/60">
            <Button
              variant="outline"
              disabled
              className="w-full text-xs font-semibold h-10 rounded-xl opacity-60"
            >
              Included by Default
            </Button>
          </CardFooter>
        </Card>

        {/* Tier 2: Paid Plan 1: Core Pass (₹21 / 24 hours) */}
        <Card className="flex flex-col justify-between border-border bg-card shadow-sm transition-all hover:border-zinc-700">
          <div>
            <CardHeader className="space-y-3 pb-4">
              <div className="flex items-center justify-between h-7">
                <Badge variant="outline" className="font-mono text-[11px] text-zinc-300 border-zinc-800">
                  Sprint Pass (24h)
                </Badge>
                {isCurrentPlan(PLAN_CORE_PASS) ? (
                  <Badge variant="secondary" className="font-mono text-[10px] bg-zinc-100 text-zinc-950">
                    Active Pass
                  </Badge>
                ) : (
                  <span className="font-mono text-[10px] text-zinc-500">
                    Single Contest
                  </span>
                )}
              </div>
              <div className="h-14">
                <CardTitle className="text-xl font-bold tracking-tight text-foreground">
                  Core Pass
                </CardTitle>
                <CardDescription className="text-xs mt-1 leading-relaxed">
                  24-hour sprint pass for CodeChef Starters, Cook-Offs, and rated contest rounds.
                </CardDescription>
              </div>
            </CardHeader>

            <CardContent className="space-y-5 pt-0">
              {/* Price Container */}
              <div className="py-3 border-y border-border">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-4xl font-extrabold tracking-tight text-foreground tabular-nums">
                    ₹21
                  </span>
                  <span className="text-xs text-muted-foreground font-medium">/ 24 hours</span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground font-mono">
                  <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <span>Flat ₹21 total • Instant 24-hr unlock</span>
                </div>
              </div>

              {/* Quota Specification Block */}
              <div className="rounded-xl bg-muted/40 border border-border/60 p-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Daily Solve Quota:</span>
                  <span className="font-semibold text-foreground font-mono">25 High-Speed Solves</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Device Quota:</span>
                  <span className="font-semibold text-foreground font-mono">1 Device</span>
                </div>
              </div>

              {/* Feature Checklist */}
              <ul className="space-y-3 text-xs pt-1">
                <li className="flex items-center gap-2.5 text-foreground">
                  <Check className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span>25 high-speed AI solves (24h)</span>
                </li>
                <li className="flex items-center gap-2.5 text-foreground">
                  <Check className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span>Indentation-safe Monaco injection</span>
                </li>
                <li className="flex items-center gap-2.5 text-foreground">
                  <Check className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span>Fast I/O templates (Zero TLE)</span>
                </li>
                <li className="flex items-center gap-2.5 text-foreground">
                  <Check className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span>1 paired Chromium extension device</span>
                </li>
                <li className="flex items-center gap-2.5 text-foreground">
                  <Check className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span>Code Optimizer &amp; Error Debugger</span>
                </li>
                <li className="flex items-center gap-2.5 text-muted-foreground">
                  <span className="w-4 h-4 shrink-0 text-center font-mono leading-none">—</span>
                  <span>Bring Your Own Key (BYOK) disabled</span>
                </li>
              </ul>
            </CardContent>
          </div>

          <CardFooter className="pt-4 border-t border-border/60">
            <Button
              variant="outline"
              onClick={() => handleCheckout(PLAN_CORE_PASS)}
              disabled={loadingPlan === PLAN_CORE_PASS}
              className="w-full text-xs font-semibold h-10 rounded-xl"
            >
              {loadingPlan === PLAN_CORE_PASS ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Preparing Order...</span>
                </>
              ) : (
                <>
                  <span>Unlock 24h Pass (₹21)</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </Button>
          </CardFooter>
        </Card>

        {/* Tier 3: Paid Plan 2: AutoPilot Pass (₹61 / 7 days) — Linear Style Elevated Card */}
        <Card className="flex flex-col justify-between border-zinc-700 bg-zinc-900/50 transition-colors">
          <div>
            <CardHeader className="space-y-3 pb-4">
              <div className="flex items-center justify-between h-7">
                <Badge variant="outline" className="font-mono text-[11px] text-zinc-200 border-zinc-700 bg-zinc-800/80">
                  7-Day AutoPilot
                </Badge>
                <span className="font-mono text-[10px] text-zinc-200 bg-zinc-800 px-2 py-0.5 rounded border border-zinc-700">
                  Save 58%
                </span>
              </div>
              <div className="h-14">
                <CardTitle className="text-xl font-bold tracking-tight text-white">
                  AutoPilot Pass
                </CardTitle>
                <CardDescription className="text-xs mt-1 leading-relaxed text-zinc-400">
                  Full 168-hour autonomous pass across 3 devices with personal BYOK keys.
                </CardDescription>
              </div>
            </CardHeader>

            <CardContent className="space-y-5 pt-0">
              {/* Price Container */}
              <div className="py-3 border-y border-zinc-800">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-4xl font-extrabold tracking-tight text-white tabular-nums">
                    ₹61
                  </span>
                  <span className="text-xs text-zinc-400 font-medium">/ 7 days</span>
                  <span className="ml-auto text-[10px] font-mono text-zinc-400">
                    ~₹8.7 / day
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-[11px] text-zinc-400 font-mono">
                  <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  <span>Flat ₹61 total • Full 168 hours of access</span>
                </div>
              </div>

              {/* Quota Specification Block */}
              <div className="rounded-xl bg-zinc-950/80 border border-zinc-800 p-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Daily Solve Quota:</span>
                  <span className="font-semibold text-white font-mono">100 / day + Unlimited BYOK</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Device Quota:</span>
                  <span className="font-semibold text-zinc-200 font-mono">3 Devices (Desktop + Laptop)</span>
                </div>
              </div>

              {/* Feature Checklist */}
              <ul className="space-y-3 text-xs pt-1">
                <li className="flex items-center gap-2.5 text-zinc-200">
                  <Check className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span>100 req/day + <strong>Unlimited BYOK</strong></span>
                </li>
                <li className="flex items-center gap-2.5 text-zinc-200">
                  <Check className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span>1-Click Monaco AST code injection</span>
                </li>
                <li className="flex items-center gap-2.5 text-zinc-200">
                  <Check className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span>EPC-PFS Multi-File Project Synthesis</span>
                </li>
                <li className="flex items-center gap-2.5 text-zinc-200">
                  <Check className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span>3 Devices (Desktop &amp; Laptop)</span>
                </li>
                <li className="flex items-center gap-2.5 text-zinc-200">
                  <Check className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span>Full 1-Click Autonomous Solve &amp; Test Loop</span>
                </li>
                <li className="flex items-center gap-2.5 text-zinc-200">
                  <Check className="w-4 h-4 text-zinc-300 shrink-0" />
                  <span>Personal OpenAI, Claude, Gemini, DeepSeek &amp; OpenRouter Keys</span>
                </li>
              </ul>
            </CardContent>
          </div>

          <CardFooter className="pt-4 border-t border-zinc-800">
            <Button
              variant="default"
              onClick={() => handleCheckout(PLAN_AUTOPILOT_PASS)}
              disabled={loadingPlan === PLAN_AUTOPILOT_PASS}
              className="w-full text-xs font-semibold h-10 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 shadow-sm"
            >
              {loadingPlan === PLAN_AUTOPILOT_PASS ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Preparing Order...</span>
                </>
              ) : (
                <>
                  <span>Unlock AutoPilot (₹61)</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </Button>
          </CardFooter>
        </Card>
      </div>

      {/* Aligned Comparison Accordion using Shadcn Table & Button */}
      <div className="w-full pt-2">
        <Button
          variant="outline"
          onClick={() => setShowComparison(!showComparison)}
          className="w-full h-11 px-4 rounded-xl flex items-center justify-between text-xs text-foreground"
        >
          <div className="flex items-center gap-2.5 font-medium">
            <Layers className="w-4 h-4 text-primary" />
            <span>Compare Detailed Specifications (Side-by-Side)</span>
          </div>
          <div className="flex items-center gap-1.5 text-muted-foreground text-[11px] font-mono">
            <span>{showComparison ? "Hide Comparison" : "View Comparison"}</span>
            {showComparison ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </div>
        </Button>

        {showComparison && (
          <div className="mt-4 rounded-xl border border-border bg-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow className="font-mono text-[11px] bg-muted/40">
                  <TableHead className="p-3.5 text-muted-foreground font-medium">Capability</TableHead>
                  <TableHead className="p-3.5 text-foreground font-semibold">Free Tier</TableHead>
                  <TableHead className="p-3.5 text-primary font-semibold">Core Pass (₹21)</TableHead>
                  <TableHead className="p-3.5 text-zinc-100 font-semibold">AutoPilot Pass (₹61)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="text-xs">
                <TableRow>
                  <TableCell className="p-3.5 text-muted-foreground">Validity Period</TableCell>
                  <TableCell className="p-3.5 font-mono">Continuous</TableCell>
                  <TableCell className="p-3.5 font-mono font-medium text-primary">24 Hours</TableCell>
                  <TableCell className="p-3.5 font-mono font-medium text-zinc-100">7 Days (168 Hours)</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="p-3.5 text-muted-foreground">Effective Daily Cost</TableCell>
                  <TableCell className="p-3.5 font-mono">₹0 / day</TableCell>
                  <TableCell className="p-3.5 font-mono">₹21 / day</TableCell>
                  <TableCell className="p-3.5 font-mono font-medium text-zinc-200">~₹8.70 / day (Save 58%)</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="p-3.5 text-muted-foreground">AI Quota / Day</TableCell>
                  <TableCell className="p-3.5 font-mono">5 solves</TableCell>
                  <TableCell className="p-3.5 font-mono">25 solves</TableCell>
                  <TableCell className="p-3.5 font-mono font-medium text-zinc-100">100 / day (Unlimited BYOK)</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="p-3.5 text-muted-foreground">Registered Devices</TableCell>
                  <TableCell className="p-3.5 font-mono">1 Device</TableCell>
                  <TableCell className="p-3.5 font-mono">1 Device</TableCell>
                  <TableCell className="p-3.5 font-mono font-medium text-zinc-100">3 Devices</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="p-3.5 text-muted-foreground">Monaco Injection Safety</TableCell>
                  <TableCell className="p-3.5">Basic Clipboard</TableCell>
                  <TableCell className="p-3.5 text-zinc-200 font-medium">✓ Indentation-Safe</TableCell>
                  <TableCell className="p-3.5 text-zinc-200 font-medium">✓ 1-Click Auto-Pilot</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="p-3.5 text-muted-foreground">EPC-PFS Multi-File Projects</TableCell>
                  <TableCell className="p-3.5 text-muted-foreground font-mono">—</TableCell>
                  <TableCell className="p-3.5 text-muted-foreground">Single File</TableCell>
                  <TableCell className="p-3.5 text-zinc-200 font-medium">✓ Full Multi-File Synthesis</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="p-3.5 text-muted-foreground">Bring Your Own Key (BYOK)</TableCell>
                  <TableCell className="p-3.5 text-muted-foreground font-mono">—</TableCell>
                  <TableCell className="p-3.5 text-muted-foreground font-mono">—</TableCell>
                  <TableCell className="p-3.5 text-zinc-200 font-medium">✓ OpenAI, Claude, Gemini, DeepSeek, OpenRouter</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="p-3.5 text-muted-foreground">Code Optimizer &amp; Error Fix</TableCell>
                  <TableCell className="p-3.5 text-muted-foreground font-mono">—</TableCell>
                  <TableCell className="p-3.5 text-zinc-200 font-medium">✓ Included</TableCell>
                  <TableCell className="p-3.5 text-zinc-200 font-medium">✓ Included</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="p-3.5 text-muted-foreground">Autonomous Practice Loop</TableCell>
                  <TableCell className="p-3.5 text-muted-foreground">Manual Copy</TableCell>
                  <TableCell className="p-3.5 text-primary font-medium">In-Panel 1-Click Replace</TableCell>
                  <TableCell className="p-3.5 text-zinc-100 font-semibold">✓ Full Floating AutoPilot</TableCell>
                </TableRow>
                <TableRow>
                  <TableCell className="p-3.5 text-muted-foreground">Auto-Renewal / Auto-Debit</TableCell>
                  <TableCell className="p-3.5 text-zinc-300 font-mono">None</TableCell>
                  <TableCell className="p-3.5 text-zinc-300 font-mono">None (One-time)</TableCell>
                  <TableCell className="p-3.5 text-zinc-300 font-mono">None (One-time)</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {/* Developer Sandbox Gateway Modal using Shadcn Dialog & Button */}
      <Dialog open={!!sandboxOrder} onOpenChange={(open) => !open && setSandboxOrder(null)}>
        <DialogContent className="max-w-md sm:rounded-2xl p-0 overflow-hidden">
          <DialogHeader className="p-6 pb-4 border-b border-border bg-muted/30">
            <div className="flex items-center gap-2 mb-2 font-mono text-[11px]">
              <Badge variant="outline" className="border-zinc-700 text-zinc-300 font-medium">
                DEVELOPER SANDBOX GATEWAY
              </Badge>
              <span className="text-muted-foreground">•</span>
              <span className="text-primary font-mono">Test mode</span>
            </div>
            <DialogTitle className="text-lg font-bold">
              Complete {sandboxOrder?.planName}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground mt-1 leading-relaxed">
              Razorpay is running in local test sandbox mode. You can simulate a verified transaction to immediately test pass activation.
            </DialogDescription>
          </DialogHeader>

          <div className="p-6 space-y-4">
            <div className="p-4 rounded-xl bg-muted/40 border border-border space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Selected Pass</span>
                <span className="font-semibold text-foreground">{sandboxOrder?.planName}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Transaction Amount</span>
                <span className="font-mono font-semibold text-zinc-100 text-sm">
                  ₹{((sandboxOrder?.amount || 0) / 100).toFixed(0)}
                </span>
              </div>
              <Separator />
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted-foreground font-mono">Order ID</span>
                <span className="text-foreground font-mono text-[10px] truncate max-w-[200px]">
                  {sandboxOrder?.orderId}
                </span>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-primary/10 border border-primary/20 text-primary text-xs flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="text-[11px] leading-relaxed">
                Clicking below performs an authenticated HMAC webhook verification against your local FastAPI backend, activating pass entitlements across your web portal and extension.
              </p>
            </div>

            <Button
              onClick={handleSandboxSimulate}
              disabled={isSimulatingPayment}
              className="w-full h-11 text-xs font-semibold rounded-xl"
            >
              {isSimulatingPayment ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying Sandbox Payment...</span>
                </>
              ) : (
                <>
                  <ArrowRight className="w-4 h-4" />
                  <span>Simulate Verified Payment (Instant Activation)</span>
                </>
              )}
            </Button>

            <p className="text-[10px] text-muted-foreground text-center font-mono">
              Production Setup: Configure RAZORPAY_KEY_ID in backend/.env for live bank checkout.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
