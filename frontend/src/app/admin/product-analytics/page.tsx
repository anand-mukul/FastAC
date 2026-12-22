"use client";

import * as React from "react";
import {
  Cpu,
  ShieldAlert,
  RefreshCw,
  GitBranch,
  Terminal,
  Clock,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminStatCard } from "@/components/admin/admin-stat-card";
import { Button } from "@/components/ui/button";
import { adminApi, AdminProductAnalytics } from "@/lib/api";

export default function AdminProductAnalyticsPage() {
  const [data, setData] = React.useState<AdminProductAnalytics | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);

  const fetchProductData = React.useCallback(async () => {
    try {
      setRefreshing(true);
      const res = await adminApi.getProductAnalytics();
      setData(res);
    } catch (err) {
      setData(null);
      console.error("Failed to load product analytics:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void Promise.resolve().then(() => fetchProductData());
  }, [fetchProductData]);

  const totalRequests = data?.total_measured_requests ?? 0;
  const avgLatency = Math.round(data?.average_latency_ms ?? 0);
  const p50 = Math.round(data?.p50_latency_ms ?? 0);
  const p95 = Math.round(data?.p95_latency_ms ?? 0);
  const failureCategories = data?.failure_categories ?? {};
  const featureBreakdown = data?.feature_adoption ?? [];
  const totalAiCalls = data?.total_ai_calls ?? totalRequests;
  const errorRatePct = data?.error_rate_percent ?? 0;
  const successRatePct = totalAiCalls > 0 ? Math.max(0, 100 - errorRatePct).toFixed(1) : "—";
  const fallbackRecoveryPct =
    data?.fallback_recovery_rate_percent != null
      ? `${data.fallback_recovery_rate_percent.toFixed(1)}%`
      : "—";

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Product analytics"
        description="See feature usage, latency and errors over the last 30 days."
        breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Telemetry" }]}
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={fetchProductData}
            disabled={refreshing}
            className="h-8 gap-1.5 text-xs"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
        }
      />

      {!data ? <p role="status" className="rounded-xl border bg-card p-6">{loading ? "Loading analytics…" : "Analytics unavailable. Refresh to retry."}</p> : <>
      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <AdminStatCard
          title="Measured Executions"
          value={loading ? "..." : totalRequests.toLocaleString()}
          changeLabel="30-day event window"
          icon={<Terminal className="size-4 text-primary" />}
          subtitle="AI requests with recorded latency"
        />
        <AdminStatCard
          title="Average Latency"
          value={loading ? "..." : totalRequests > 0 ? `${avgLatency}ms` : "N/A"}
          changeLabel="End-to-end duration"
          icon={<Clock className="size-4 text-success" />}
          subtitle={`P50: ${p50}ms • P95: ${p95}ms`}
        />
        <AdminStatCard
          title="AI Request Success"
          value={loading ? "..." : totalAiCalls > 0 ? `${successRatePct}%` : "N/A"}
          changeLabel={`${data?.failed_calls ?? 0} failed calls`}
          icon={<Cpu className="size-4 text-primary" />}
          subtitle={`${totalAiCalls} recorded executions`}
        />
        <AdminStatCard
          title="Fallback Recovery"
          value={loading ? "..." : fallbackRecoveryPct}
          changeLabel="Provider cascade"
          icon={<GitBranch className="size-4 text-primary" />}
          subtitle="Share of successful retries"
        />
      </div>

      {/* Feature Breakdown Table & Failure Categories */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-5 lg:col-span-2">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <h3 className="text-base font-semibold text-foreground">Feature Adoption & Latency</h3>
            <span className="text-xs text-muted-foreground">30-Day Rollup</span>
          </div>

          <div className="mt-4 overflow-x-auto">
            {featureBreakdown.length > 0 ? (
              <table className="w-full text-xs text-left">
                <thead className="border-b border-border bg-muted/30 font-mono text-muted-foreground">
                  <tr>
                    <th className="p-2.5">Feature Operation</th>
                    <th className="p-2.5">Executions</th>
                    <th className="p-2.5">Unique Users</th>
                    <th className="p-2.5">Avg Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50">
                  {featureBreakdown.map((f, i) => (
                    <tr key={i} className="hover:bg-muted/20">
                      <td className="p-2.5 font-mono text-foreground font-medium">{f.feature_name}</td>
                      <td className="p-2.5 font-mono text-muted-foreground">{f.usage_count}</td>
                      <td className="p-2.5 font-mono text-muted-foreground">{f.unique_users}</td>
                      <td className="p-2.5 font-mono text-muted-foreground">{Math.round(f.avg_latency_ms)}ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-muted-foreground py-8 text-center">
                No feature adoption telemetry recorded in the last 30 days.
              </p>
            )}
          </div>
        </div>

        {/* Runtime Failure Categories */}
        <div className="rounded-xl border border-border bg-card p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-border">
              <h3 className="text-base font-semibold text-foreground">Failure Categories</h3>
              <ShieldAlert className="size-4 text-warning" />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">Exceptions recorded across AI pipelines</p>

            <div className="mt-4 space-y-2.5">
              {Object.keys(failureCategories).length > 0 ? (
                Object.entries(failureCategories).map(([cat, count]) => (
                  <div key={cat} className="flex items-center justify-between rounded-lg border border-border bg-muted/20 p-2 text-xs">
                    <span className="font-mono text-muted-foreground">{cat}</span>
                    <span className="font-mono font-bold text-foreground">{count}</span>
                  </div>
                ))
              ) : (
                <p className="text-sm text-muted-foreground py-6 text-center">Zero failures recorded.</p>
              )}
            </div>
          </div>

          <div className="mt-4 rounded-lg bg-muted/40 p-3 text-xs border border-border/60">
            <span className="text-sm text-muted-foreground block">
              Telemetry events are privacy-preserving. Prompt source code and customer repositories are never logged.
            </span>
          </div>
        </div>
      </div>
    </>}
    </div>
  );
}

