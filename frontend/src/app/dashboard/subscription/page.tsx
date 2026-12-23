"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Zap,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { dailyQuota } from "@/lib/reporting";
import { PricingTable } from "@/components/PricingTable";
import { useAuth } from "@/lib/auth-context";
import {
  subscriptionApi,
  SubscriptionSummary,
  PLAN_FREE,
} from "@/lib/api";
import { toast } from "sonner";

export default function UserSubscriptionPage() {
  const router = useRouter();
  const { token, isLoading } = useAuth();
  const [subscription, setSubscription] = useState<SubscriptionSummary | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [canceling, setCanceling] = useState(false);

  useEffect(() => {
    if (!isLoading && !token) {
      router.push("/login");
    }
  }, [isLoading, token, router]);

  const loadSub = useCallback(async () => {
    try {
      setRefreshing(true);
      const data = await subscriptionApi.getMySubscription();
      setSubscription(data);
    } catch (err) {
      setSubscription(null);
      console.error("Failed to load subscription:", err);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (token) {
      void Promise.resolve().then(() => loadSub());
    }
  }, [token, loadSub]);

  const handleCancel = async () => {
    if (!confirm("Are you sure you want to cancel your paid plan? You will retain access until the end of your billing cycle.")) {
      return;
    }
    try {
      setCanceling(true);
      await subscriptionApi.cancel();
      toast.success("Subscription canceled. You have access until the end of this billing period.");
      await loadSub();
    } catch (err: any) {
      toast.error(err.message || "Failed to cancel subscription");
    } finally {
      setCanceling(false);
    }
  };

  const isPaid = subscription && subscription.plan_id !== PLAN_FREE && subscription.status.toUpperCase() === "ACTIVE";
  const quota = dailyQuota(subscription);
  const pct = quota?.percent ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/80">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Plan and limits</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Compare passes and check your current allowance.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={loadSub}
          disabled={refreshing}
          className="h-8 gap-1.5 text-xs self-start sm:self-auto"
        >
          <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </Button>
      </div>

        {!subscription ? <p role="status" className="rounded-xl border bg-card p-6 text-sm">
          {refreshing ? "Loading plan…" : "Plan details unavailable. Refresh to try again."}
        </p> : (
        <div className="rounded-xl border border-border bg-card p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
            <div className="space-y-1">
              <span className="text-sm text-muted-foreground font-semibold">Current plan</span>
              <div className="flex items-center gap-2.5">
                <h2 className="text-xl font-semibold text-foreground">
                  {subscription.plan_name}
                </h2>
                <span className="text-sm text-muted-foreground capitalize">{subscription.status.toLowerCase().replaceAll("_"," ")}</span>
              </div>
            </div>

            {isPaid && (
              <div className="flex items-center gap-3">
                {subscription?.cancel_at_period_end ? (
                  <span className="text-xs text-warning font-medium">Cancels at period end</span>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleCancel}
                    disabled={canceling}
                    className="text-xs text-destructive hover:text-destructive hover:bg-rose-500/10"
                  >
                    <XCircle className="mr-1.5 size-3.5" />
                    <span>{canceling ? "Canceling..." : "Cancel plan"}</span>
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Quota Progress & Quota Breakdown */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            <div className="space-y-2 xl:col-span-2">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-foreground flex items-center gap-1.5">
                  <Zap className="size-3.5 text-primary" />
                  AI requests
                </span>
                <span className="font-mono text-muted-foreground">
                  {quota ? quota.used + " of " + quota.limit + " used" : "Unavailable"}
                </span>
              </div>
              <div hidden={!quota?.limit} role="progressbar" aria-label="AI requests used" aria-valuenow={pct} className="h-2 w-full rounded bg-muted overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    pct > 90 ? "bg-rose-500" : pct > 75 ? "bg-amber-500" : "bg-primary"
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="text-sm text-muted-foreground block">
                {subscription.plan_id === "PLAN_CORE_PASS"
                  ? subscription.ai_usage_limit + " requests per 24-hour pass."
                  : subscription.plan_id === "PLAN_AUTOPILOT_PASS"
                  ? subscription.ai_usage_limit + " requests per 7-day pass."
                  : "Resets at midnight IST."}
                {(subscription.credit_balance ?? 0) > 0
                  ? isPaid
                    ? ` +${subscription.credit_balance} boost credits available.`
                    : ` ${subscription.credit_balance} boost credits paused until your next paid pass.`
                  : ""}
              </span>
            </div>

            <div className="rounded-lg bg-muted/40 p-4 border border-border text-xs space-y-2">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Device limit</span>
                <span className="font-mono font-bold text-foreground">
                  {subscription.device_limit}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Concurrent sessions</span>
                <span className="font-mono font-bold text-foreground">
                  {subscription.concurrent_session_limit}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Access until</span>
                <span className="font-mono text-foreground">
                  {isPaid && subscription?.current_period_end
                    ? new Date(subscription.current_period_end).toLocaleString("en-IN", {timeZone: "Asia/Kolkata"}) + " IST"
                    : "Continuous"}
                </span>
              </div>
            </div>
          </div>
        </div>
        )}

        {/* Upgrade / Change Plan Section */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold tracking-tight">Available plans</h2>
              <p className="text-sm text-muted-foreground">
                Compare access periods, solve limits and included features.
              </p>
            </div>
          </div>

          <PricingTable currentSub={subscription} onSuccess={loadSub} />
        </div>
    </div>
  );
}
