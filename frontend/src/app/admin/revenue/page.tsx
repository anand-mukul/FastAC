"use client";

import * as React from "react";
import {
  TrendingUp,
  DollarSign,
  RotateCcw,
  RefreshCw,
  Layers,
  ShieldCheck,
} from "lucide-react";
import { TrendPanel } from "@/components/admin/metric-charts";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminStatCard } from "@/components/admin/admin-stat-card";
import { Button } from "@/components/ui/button";
import { adminApi, AdminRevenueAnalytics } from "@/lib/api";

export default function AdminRevenuePage() {
  const [revenue, setRevenue] = React.useState<AdminRevenueAnalytics | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [days, setDays] = React.useState(30);

  const sequence = React.useRef(0);
  const fetchRevenue = React.useCallback(async () => {
    const request = ++sequence.current;
    try {
      setRefreshing(true);
      const data = await adminApi.getRevenueAnalytics(days);
      if (request === sequence.current) setRevenue(data);
    } catch (err) {
      if (request === sequence.current) setRevenue(null);
      console.error("Failed to load revenue analytics:", err);
    } finally {
      if (request === sequence.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [days]);

  React.useEffect(() => {
    void Promise.resolve().then(() => fetchRevenue());
  }, [fetchRevenue]);

  const timelineData = revenue?.daily_revenue_timeline?.map((item) => ({
    date: item.date,
    revenue: item.amount_rupees,
    payments: item.payment_count,
  })) || [];

  const planBreakdown = revenue?.revenue_by_plan || [];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Revenue"
        description="Gross volume includes authorized and refunded orders. Net volume deducts refunds and may include pending captures."
        breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Revenue" }]}
        actions={
          <div className="flex items-center gap-2">
            <select
              value={days}
              aria-label="Reporting period"
              onChange={(e) => { sequence.current++; setLoading(true); setRevenue(null); setDays(Number(e.target.value)); }}
              className="h-8 rounded-lg border border-border bg-card px-2.5 text-sm font-medium text-foreground focus:outline-hidden"
            >
              <option value={7}>Last 7 Days</option>
              <option value={30}>Last 30 Days</option>
              <option value={90}>Last 90 Days</option>
            </select>
            <Button
              variant="outline"
              size="sm"
              onClick={fetchRevenue}
              disabled={refreshing}
              className="h-8 gap-1.5 text-xs"
            >
              <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </Button>
          </div>
        }
      />

      {!revenue ? <p role="status">{loading ? "Loading revenue…" : "Revenue unavailable. Use Sync to retry."}</p> : <>
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <AdminStatCard
          title="Gross payment volume"
          value={loading ? "..." : `₹${(revenue?.gross_collected_rupees ?? 0).toLocaleString()}`}
          icon={<DollarSign className="size-4 text-success" />}
          subtitle={`$${(revenue?.gross_collected_usd ?? 0).toFixed(2)} USD`}
        />
        <AdminStatCard
          title="Total Refunds"
          value={loading ? "..." : `₹${(revenue?.total_refunds_rupees ?? 0).toLocaleString()}`}
          icon={<RotateCcw className="size-4 text-warning" />}
          subtitle="Reversed settlement"
        />
        <AdminStatCard
          title="Net payment volume"
          value={loading ? "..." : `₹${(revenue?.net_revenue_rupees ?? 0).toLocaleString()}`}
          icon={<TrendingUp className="size-4 text-success" />}
          subtitle={`$${(revenue?.net_revenue_usd ?? 0).toFixed(2)} USD post-refund`}
        />
        <AdminStatCard
          title="Estimated MRR"
          value={loading ? "..." : `₹${(revenue?.estimated_mrr_rupees ?? 0).toLocaleString()}`}
          icon={<Layers className="size-4 text-primary" />}
          subtitle={`ARR ~₹${(revenue?.estimated_arr_rupees ?? 0).toLocaleString()} • ${revenue?.active_paid_subscriptions ?? 0} active`}
        />
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Revenue Collection Chart */}
        <div className="rounded-xl border border-border bg-card p-5 lg:col-span-2">
          <div className="flex items-center justify-between pb-4 border-b border-border">
            <div>
              <h3 className="text-base font-semibold text-foreground">Daily payment volume</h3>
              <p className="text-sm text-muted-foreground">Order amounts in INR</p>
            </div>
            <span className="text-xs font-mono font-medium text-muted-foreground">Period: {days} Days</span>
          </div>

          <div className="h-64 pt-4 w-full">
            <TrendPanel data={timelineData} label="Revenue" />
          </div>
        </div>

        {/* Revenue Breakdown by Plan */}
        <div className="rounded-xl border border-border bg-card p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="text-base font-semibold text-foreground">Revenue by Plan</h3>
              <span className="text-xs text-muted-foreground">Tiers</span>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">Distribution across Developer and Autopilot passes</p>

            <div className="mt-4 space-y-3">
              {planBreakdown.length > 0 ? (
                planBreakdown.map((item, idx) => (
                  <div key={idx} className="rounded-lg border border-border/60 bg-muted/30 p-3 space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-foreground">{item.plan}</span>
                      <span className="font-mono font-bold text-success">₹{item.revenue_rupees.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between text-sm text-muted-foreground">
                      <span>Purchases: {item.count}</span>
                      <span>Avg ticket: ₹{Math.round(item.revenue_rupees / (item.count || 1))}</span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  No plan breakdown data yet.
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 rounded-lg bg-emerald-500/10 p-3 text-xs text-success border border-emerald-500/20">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldCheck className="size-4" />
              <span>Payment status</span>
            </div>
            <p className="mt-1 text-xs text-success dark:text-success">
              Review captured, pending and refunded orders in Payments.
            </p>
          </div>
        </div>
      </div>
      </>}
    </div>
  );
}
