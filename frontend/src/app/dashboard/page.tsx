"use client";
import { dailyQuota } from "@/lib/reporting";

import * as React from "react";
import Link from "next/link";
import { RefreshCw, ArrowRight, CreditCard, KeyRound, LifeBuoy, Laptop } from "lucide-react";
import { ExtensionModal } from "@/components/extension-modal";
import { useAuth } from "@/lib/auth-context";
import {
  subscriptionApi,
  SubscriptionSummary,
  devicesApi,
  DeviceItem,
  PLAN_FREE,
} from "@/lib/api";
import { Button } from "@/components/ui/button";

export default function CustomerDashboardPage() {
  const { user } = useAuth();
  const [subscription, setSubscription] = React.useState<SubscriptionSummary | null>(null);
  const [devices, setDevices] = React.useState<DeviceItem[] | null>(null);
  const [loading, setLoading] = React.useState(true);

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      const [subData, devicesData] = await Promise.allSettled([
        subscriptionApi.getMySubscription(),
        devicesApi.list(),
      ]);

      setSubscription(subData.status === "fulfilled" ? subData.value : null);
      setDevices(devicesData.status === "fulfilled" ? devicesData.value : null);
    } catch (err) {
      console.error("Failed to load dashboard data:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void Promise.resolve().then(() => loadData());
  }, [loadData]);

  const isPaid = subscription && subscription.plan_id !== PLAN_FREE && subscription.status.toUpperCase() === "ACTIVE";
  const quota = dailyQuota(subscription);
  const deviceCount = devices?.filter(d => d.device_status.toUpperCase() === "ACTIVE").length;
  const missing = loading ? "…" : "—";
  const shortcuts = [
    {label: "Connected devices", href: "/dashboard/devices", icon: Laptop},
    {label: "Payment history", href: "/dashboard/billing", icon: CreditCard},
    {label: "Password and sessions", href: "/dashboard/security", icon: KeyRound},
    {label: "Support tickets", href: "/dashboard/support", icon: LifeBuoy},
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1>Welcome back{user?.display_name && ", "+user.display_name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">Your daily usage, plan and connected devices.</p>
        </div>
        <Button variant="outline" onClick={loadData} disabled={loading}>
          <RefreshCw className={loading ? "animate-spin" : ""}/> Refresh
        </Button>
      </div>
      {!loading && (!quota || !devices) && <p role="alert" className="rounded-lg border bg-card p-4 text-sm">Some account data is unavailable. Refresh to try again.</p>}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="flex flex-col justify-between gap-5 rounded-xl border bg-card p-6">
          <h2 className="font-semibold">Daily solves</h2>
          <div>
            {quota && <p className="text-muted-foreground"><strong className="mr-1 text-4xl font-semibold tracking-tight text-foreground">{quota.remaining}</strong> remaining</p>}
            <div className="my-4 h-2 rounded bg-muted" hidden={!quota?.limit} role="progressbar" aria-label="Daily quota used" aria-valuenow={quota?.percent}>
              <div className="h-full rounded bg-primary" style={{width: (quota?.percent ?? 0)+"%"}}/>
            </div>
            <p className="text-sm text-muted-foreground">{quota ? quota.used+" of "+quota.limit+" used today" : loading ? "Checking usage…" : "Usage unavailable"}</p>
          </div>
          <Link className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline" href="/dashboard/usage">View usage <ArrowRight size={16}/></Link>
        </section>
        <section className="space-y-5 rounded-xl border bg-card p-6">
          <h2 className="font-semibold">Plan details</h2>
          <dl className="divide-y text-sm">
            <div className="flex justify-between gap-3 py-3"><dt className="text-muted-foreground">Current plan</dt><dd>{subscription?.plan_name ?? missing}</dd></div>
            <div className="flex justify-between gap-3 py-3"><dt className="text-muted-foreground">Active devices</dt><dd>{deviceCount ?? missing}{deviceCount != null && subscription?.device_limit != null && " of " + subscription.device_limit}</dd></div>
            {subscription?.current_period_end && <div className="flex justify-between gap-3 py-3"><dt className="text-muted-foreground">Access until</dt><dd>{new Date(subscription.current_period_end).toLocaleString()}</dd></div>}
          </dl>
          <Link className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline" href="/dashboard/subscription">{isPaid ? "Manage plan" : "Compare plans"} <ArrowRight size={16}/></Link>
        </section>
        <section className="space-y-4 rounded-xl border bg-card p-6">
          <h2 className="font-semibold">FastAC for Chrome</h2>
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">Install the extension on your computer, then sign in with this account. Open the side panel on CodeChef to review the current problem.</p>
          <ExtensionModal />
        </section>
        <section className="rounded-xl border bg-card px-6 py-3">
          <h2 className="sr-only">Account shortcuts</h2>
          <div className="divide-y">
            {shortcuts.map(({label,href,icon:Icon})=><Link key={href} href={href} className="flex items-center gap-3 py-3 text-sm font-medium hover:text-primary">
              <Icon size={17} className="text-muted-foreground"/>{label}<ArrowRight size={15} className="ml-auto text-muted-foreground"/>
            </Link>)}
          </div>
        </section>
      </div>
    </div>
  );
}
