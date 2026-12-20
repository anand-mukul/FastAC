"use client";
import { dailyQuota } from "@/lib/reporting";

import * as React from "react";
import Link from "next/link";
import {
  RefreshCw,
  Shield,
  ArrowRight,
} from "lucide-react";
import { healthApi, PublicReadyStatus, subscriptionApi, SubscriptionSummary } from "@/lib/api";
import { Button } from "@/components/ui/button";

export default function CustomerUsagePage() {
  const [sub, setSub] = React.useState<SubscriptionSummary | null>(null);
  const [readyStatus, setReadyStatus] = React.useState<PublicReadyStatus | null>(null);
  const [refreshing, setRefreshing] = React.useState(true);

  const fetchUsage = React.useCallback(async () => {
    try {
      setRefreshing(true);
      const [subData, statusData] = await Promise.all([
        subscriptionApi.getMySubscription(),
        healthApi.getReadyStatus(),
      ]);
      setSub(subData);
      setReadyStatus(statusData);
    } catch (err) {
      setSub(null);
      setReadyStatus(null);
      console.error("Failed to load subscription usage:", err);
    } finally {
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void Promise.resolve().then(() => fetchUsage());
  }, [fetchUsage]);

  const quota = dailyQuota(sub);
  const used = quota?.used ?? "—";
  const limit = quota?.limit ?? "—";
  const remaining = quota?.remaining ?? "—";
  const pct = quota?.percent ?? 0;

  const featureCapabilities = [
    { name: "Single-file solutions", badge: "All plans", description: "Direct algorithm code generation from challenge descriptions" },
    { name: "Error fixes", badge: "Core+ Pass", description: "Find and correct errors in a solution" },
    { name: "Code optimization", badge: "Core+ Pass", description: "Time and space complexity profiling and runtime optimization" },
    { name: "Multi-file projects", badge: "AutoPilot Pass", description: "Review changes across related files" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/80">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Usage</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Track your daily solves and see what your plan includes.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={fetchUsage}
          disabled={refreshing}
          className="h-8 gap-1.5 text-xs self-start sm:self-auto"
        >
          <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </Button>
      </div>

      {!refreshing && !quota && <p role="alert">Usage unavailable. Refresh to try again.</p>}
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-card p-4 space-y-2">
          <span className="text-sm text-muted-foreground font-medium">Daily AI Solves Used</span>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-foreground">{used}</span>
            <span className="text-sm text-muted-foreground font-mono">/ {limit}</span>
          </div>
          <span className="text-sm text-muted-foreground block font-mono">
            {quota?.limit ? pct + "% of daily limit used" : "—"}
          </span>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 space-y-2">
          <span className="text-sm text-muted-foreground font-medium">Solves Remaining</span>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-semibold tabular-nums text-success">{remaining}</span>
            <span className="text-sm text-muted-foreground font-mono">available</span>
          </div>
          <span className="text-sm text-muted-foreground block">
            Refreshes automatically at 00:00 UTC
          </span>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 space-y-2">
          <span className="text-sm text-muted-foreground font-medium">Active Reasoning Engine</span>
          <div className="flex items-baseline gap-2">
            <span className="text-lg font-bold font-mono text-primary">
              {readyStatus?.provider || "Unavailable"}
            </span>
          </div>
          <span className="text-sm text-muted-foreground block font-mono">
            {readyStatus?.model || "Model unavailable"}
          </span>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 space-y-2">
          <span className="text-sm text-muted-foreground font-medium">Plan Quota Tier</span>
          <div className="flex items-baseline gap-2">
            <span className="text-lg font-bold font-mono text-foreground">
              {sub?.plan_name ? sub.plan_name.replace("PLAN_", "").replace("_", " ") : "—"}
            </span>
          </div>
          <Link
            href="/dashboard/subscription"
            className="text-xs text-primary hover:underline font-medium inline-flex items-center gap-1"
          >
            <span>Upgrade quotas</span>
            <ArrowRight className="size-3" />
          </Link>
        </div>
      </div>

      {/* Progress & Quota Bar */}
      <div className="rounded-xl border border-border bg-card p-6 sm:p-8 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <h3 className="text-base font-semibold text-foreground">Daily usage</h3>
            <p className="text-sm text-muted-foreground">Your plan’s daily solve limit</p>
          </div>
          <span className="font-mono text-xs font-bold text-foreground">
            {used} / {limit} Solves
          </span>
        </div>

        <div hidden={!quota?.limit} role="progressbar" aria-label="Daily quota used" aria-valuenow={pct} className="h-3 w-full rounded-full bg-muted overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              pct > 90 ? "bg-rose-500" : pct > 75 ? "bg-amber-500" : "bg-primary"
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="flex items-center justify-between text-sm text-muted-foreground font-mono">
          <span>0 solves</span>
          <span>50%</span>
          <span>{limit} solves (Cap)</span>
        </div>
      </div>

      {/* Feature Breakdown Table */}
      <div className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-border">
          <h3 className="text-base font-semibold text-foreground">Features by plan</h3>
        </div>

        <div className="divide-y divide-border/60">
          {featureCapabilities.map((f, idx) => (
            <div key={idx} className="flex flex-col sm:flex-row sm:items-center justify-between py-3 gap-1">
              <div>
                <span className="font-medium text-sm text-foreground block">{f.name}</span>
                <span className="text-sm text-muted-foreground">{f.description}</span>
              </div>
              <span className="font-mono text-xs text-primary font-semibold self-start sm:self-auto">
                {f.badge}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Privacy Notice */}
      <div className="rounded-xl border border-border/80 bg-muted/20 p-4 text-sm text-muted-foreground space-y-1">
        <div className="flex items-center gap-2 font-semibold text-foreground">
          <Shield className="size-4 text-success" />
          <span>Your data</span>
        </div>
        <p className="text-sm leading-relaxed">
          Read the <Link href="/privacy" className="text-primary underline">privacy policy</Link> for details on how FastAC handles submitted code and usage data.
        </p>
      </div>
    </div>
  );
}

