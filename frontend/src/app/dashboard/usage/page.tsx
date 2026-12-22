"use client";
import { AccountPanels } from "@/components/customer/account-panels";

import * as React from "react";
import Link from "next/link";
import {
  RefreshCw,
  Shield,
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
      const [subData, statusData] = await Promise.allSettled([
        subscriptionApi.getMySubscription(),
        healthApi.getReadyStatus(),
      ]);
      setSub(subData.status === "fulfilled" ? subData.value : null);
      setReadyStatus(statusData.status === "fulfilled" ? statusData.value : null);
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

  const included = sub?.entitlements ?? sub?.feature_entitlements;
  const features = [
    ["generate","Generate solutions"], ["fix","Debug code"], ["optimize","Optimize code"],
    ["one_click_insert","Insert code into the editor"], ["project_intelligence","Multi-file projects"],
    ["byok","Use your own API key"],
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/80">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Usage</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Track your AI requests and see what your plan includes.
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

      <AccountPanels subscription={sub} loading={refreshing} details/>
      <section className="rounded-xl border bg-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <h2 className="text-lg font-semibold">Feature access</h2>
          <Link href="/dashboard/subscription" className="text-link text-sm text-primary">Compare plans</Link>
        </div>
        {included ? <ul className="divide-y">
          {features.map(([id,label])=> <li key={id} className="flex items-center justify-between gap-4 py-3 text-sm">
            <span>{label}</span>
            {included.includes(id) ? <span className="rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-foreground">Included</span>
              : <span className="shrink-0 text-muted-foreground">Not included</span>}
          </li>)}
        </ul> : <p role="status">{refreshing ? "Checking features…" : "Plan details unavailable. Refresh to retry."}</p>}
        {readyStatus?.model && <p className="border-t pt-4 text-sm text-muted-foreground">Current model · {readyStatus.model}</p>}
      </section>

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

