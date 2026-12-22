"use client";
import { AccountPanels } from "@/components/customer/account-panels";

import * as React from "react";
import Link from "next/link";
import { RefreshCw, Puzzle, CreditCard, KeyRound, LifeBuoy, Laptop } from "lucide-react";
import { ExtensionModal } from "@/components/extension-modal";
import { useAuth } from "@/lib/auth-context";
import {
  subscriptionApi,
  SubscriptionSummary,
  devicesApi,
  DeviceItem,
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

  const count = devices?.filter(device => device.device_id !== "web_portal" &&
    !device.revoked_at && device.device_status.toUpperCase() === "ACTIVE").length;
  const shortcuts = [
    {label:"Devices", href:"/dashboard/devices", icon:Laptop, detail:count == null ? "View devices" :
      count + (subscription ? " of " + subscription.device_limit : "") + " active"},
    {label:"Payments", href:"/dashboard/billing", icon:CreditCard, detail:"Orders and receipts"},
    {label:"Security", href:"/dashboard/security", icon:KeyRound, detail:"Passwords and sessions"},
    {label:"Support", href:"/dashboard/support", icon:LifeBuoy, detail:"Get help or track a ticket"},
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1>Welcome back{user?.display_name?.trim() && ", " + user.display_name.trim().split(/\s+/)[0]}</h1>
          <p className="mt-1 text-sm text-muted-foreground">Your plan and activity at a glance.</p>
        </div>
        <Button variant="outline" onClick={loadData} disabled={loading} aria-label="Refresh" title="Refresh">
          <RefreshCw className={loading ? "animate-spin" : ""}/><span className="hidden sm:inline">Refresh</span>
        </Button>
      </div>
      {!loading && (!subscription || !devices) && <p role="alert" className="rounded-xl border bg-card p-4 text-sm">Some account data is unavailable. Refresh to try again.</p>}
      <AccountPanels subscription={subscription} loading={loading}/>
      <section className="account-shortcuts" aria-label="Account shortcuts">
        {shortcuts.map(({label,href,icon:Icon,detail})=><Link key={href} href={href}>
          <span><Icon size={20}/></span>
          <strong>{label}</strong>
          <small>{detail}</small>
        </Link>)}
      </section>
      <section className="extension-tip">
        <Puzzle size={24}/>
        <div>
          <h2>FastAC for Chrome</h2>
          <p>Open the side panel on CodeChef to review code without switching tabs.</p>
        </div>
        <ExtensionModal/>
      </section>
    </div>
  );
}
