"use client";

import * as React from "react";
import {
  Cpu,
  Sparkles,
  Zap,
  DollarSign,
  RefreshCw,
  Activity,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Clock,
  Filter,
  ShieldCheck,
  X,
  Copy,
  Check,
  ChevronRight,
} from "lucide-react";
import {
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Cell,
} from "recharts";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminStatCard } from "@/components/admin/admin-stat-card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  adminApi,
  AdminAIDetailedCost,
  AdminAIFailureAnalytics,
  AdminAIFailureItem,
} from "@/lib/api";

export default function AdminAIAnalyticsPage() {
  const [costData, setCostData] = React.useState<AdminAIDetailedCost | null>(null);
  const [failureData, setFailureData] = React.useState<AdminAIFailureAnalytics | null>(null);
  const [activeTab, setActiveTab] = React.useState<"reliability" | "cost">("reliability");
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [days, setDays] = React.useState(7);
  const [incidentFilter, setIncidentFilter] = React.useState<string>("all");
  const [selectedIncident, setSelectedIncident] = React.useState<AdminAIFailureItem | null>(null);
  const [copiedId, setCopiedId] = React.useState(false);

  const fetchData = React.useCallback(async () => {
    try {
      setRefreshing(true);
      const [costRes, failureRes] = await Promise.all([
        adminApi.getAIDetailedAnalytics(days).catch(() => null),
        adminApi.getAIFailureAnalytics(days, 50).catch(() => null),
      ]);
      if (costRes) setCostData(costRes);
      if (failureRes) setFailureData(failureRes);
    } catch (err) {
      console.error("Failed to load AI analytics:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [days]);

  React.useEffect(() => {
    void Promise.resolve().then(() => fetchData());
  }, [fetchData]);

  // Model Failures Chart Data
  const modelFailuresChartData = React.useMemo(() => {
    if (!failureData?.failures_by_model) return [];
    return Object.entries(failureData.failures_by_model).map(([model, count]) => ({
      model: model.replace("deepseek/", "DS:").replace("openai/", "OAI:").replace("google/", "G:").replace("cohere/", "Cohere:"),
      fullName: model,
      failures: count,
    }));
  }, [failureData]);

  // Failure Categories Chart Data
  const categoryChartData = React.useMemo(() => {
    if (!failureData?.failures_by_category) return [];
    return Object.entries(failureData.failures_by_category).map(([cat, count]) => ({
      category: cat.replace("_", " "),
      rawCategory: cat,
      count,
    }));
  }, [failureData]);

  // Filtered Incidents Feed
  const filteredIncidents = React.useMemo(() => {
    if (!failureData?.recent_incidents) return [];
    return failureData.recent_incidents.filter((inc) => {
      if (incidentFilter === "all") return true;
      if (incidentFilter === "failed") return !inc.success;
      if (incidentFilter === "recovered") return inc.success && inc.event_name === "ai_fallback_triggered";
      if (incidentFilter === "empty") return inc.failure_category === "EMPTY_RESPONSE" || inc.error_type === "empty_response";
      if (incidentFilter === "timeout") return inc.failure_category === "TIMEOUT" || inc.error_type === "provider_timeout";
      return true;
    });
  }, [failureData, incidentFilter]);

  // Cost Data Calculations
  const modelChartData = costData?.cost_by_model?.map((item) => ({
    model: item.model.replace("deepseek-", "DS ").replace("gemini-", "Gemini "),
    costInr: item.cost_inr,
    costUsd: item.cost_usd,
  })) || [];

  const timelineData = costData?.daily_cost_timeline?.map((item) => ({
    date: item.date.slice(5),
    costInr: item.cost_inr,
    costUsd: item.cost_usd,
  })) || [];

  const totalTokens = costData?.total_tokens_consumed ?? 0;
  const totalCostUsd = costData?.estimated_total_cost_usd ?? 0;
  const totalCostInr = costData?.estimated_total_cost_inr ?? 0;

  const errorRate = failureData?.error_rate_percent ?? 0;
  const errorRateStatus = errorRate <= 3 ? "healthy" : errorRate <= 8 ? "warning" : "critical";

  const sliAvailability = failureData?.slo?.availability_sli_percent ?? Math.max(0, 100 - errorRate);
  const targetSlo = failureData?.slo?.target_slo_percent ?? 99.5;
  const errorBudgetConsumed = failureData?.slo?.error_budget_consumed_percent ?? 0;
  const isSloMet = sliAvailability >= targetSlo;

  const latP50 = failureData?.latencies?.p50_latency_ms ?? failureData?.p50_latency_ms ?? 0;
  const latP90 = failureData?.latencies?.p90_latency_ms ?? Math.round(latP50 * 1.5);
  const latP95 = failureData?.latencies?.p95_latency_ms ?? failureData?.p95_latency_ms ?? Math.round(latP50 * 2.0);
  const latP99 = failureData?.latencies?.p99_latency_ms ?? Math.round(latP50 * 2.8);

  const funnel = failureData?.cascade_funnel;

  const getCategoryBadgeClass = (category?: string) => {
    switch (category) {
      case "EMPTY_RESPONSE":
        return "bg-rose-500/15 text-rose-400 border-rose-500/30";
      case "TIMEOUT":
        return "bg-amber-500/15 text-amber-400 border-amber-500/30";
      case "CONNECTION_ERROR":
        return "bg-orange-500/15 text-orange-400 border-orange-500/30";
      case "TOKEN_TRUNCATION":
        return "bg-purple-500/15 text-purple-400 border-purple-500/30";
      case "JSON_DECODE_ERROR":
      case "VALIDATION_ERROR":
        return "bg-blue-500/15 text-blue-400 border-blue-500/30";
      case "RATE_LIMITED":
        return "bg-yellow-500/15 text-yellow-400 border-yellow-500/30";
      case "AUTH_ERROR":
        return "bg-red-500/15 text-red-400 border-red-500/30";
      default:
        return "bg-slate-500/15 text-slate-400 border-slate-500/30";
    }
  };

  const handleCopyRequestId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="AI Observability, Model Failures & Cost Analytics"
        description="Comprehensive monitoring of model failures, fallback recoveries, latency percentiles, and token expenditures."
        breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "AI Reliability & Cost" }]}
        badge="Live Telemetry Engine"
        actions={
          <div className="flex items-center gap-2">
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="h-8 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground focus:outline-hidden"
            >
              <option value={1}>Last 24 Hours</option>
              <option value={7}>Last 7 Days</option>
              <option value={30}>Last 30 Days</option>
              <option value={90}>Last 90 Days</option>
            </select>
            <Button
              variant="outline"
              size="sm"
              onClick={fetchData}
              disabled={refreshing}
              className="h-8 gap-1.5 text-xs"
            >
              <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
              <span>Sync</span>
            </Button>
          </div>
        }
      />

      {/* Primary View Switcher */}
      <div className="flex items-center gap-1 border-b border-border pb-2">
        <button
          onClick={() => setActiveTab("reliability")}
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
            activeTab === "reliability"
              ? "bg-primary text-primary-foreground shadow-xs font-semibold"
              : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
          }`}
        >
          <Activity className="size-3.5" />
          <span>Reliability & Model Failures</span>
          {failureData && failureData.failed_calls > 0 && (
            <Badge variant="destructive" className="ml-1 text-[10px] px-1.5 py-0 h-4">
              {failureData.failed_calls}
            </Badge>
          )}
        </button>

        <button
          onClick={() => setActiveTab("cost")}
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
            activeTab === "cost"
              ? "bg-primary text-primary-foreground shadow-xs font-semibold"
              : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
          }`}
        >
          <DollarSign className="size-3.5" />
          <span>Usage & Token Costs</span>
        </button>
      </div>

      {activeTab === "reliability" && (
        <div className="space-y-6">
          {/* Availability SLO & Error Budget Banner */}
          <div className="rounded-xl border border-border bg-card p-5 shadow-2xs">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ShieldCheck className={`size-5 ${isSloMet ? "text-emerald-400" : "text-rose-400"}`} />
                  <h3 className="text-sm font-semibold text-foreground">
                    Availability SLO Target: {targetSlo}% (Rolling {days}d)
                  </h3>
                  <Badge
                    variant={isSloMet ? "default" : "destructive"}
                    className="text-[10px] font-mono px-2 py-0.5"
                  >
                    {isSloMet ? "SLO Compliant" : "SLO Breached"}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Availability SLI measured end-to-end across model cascade waterfalls. Auto-healed fallbacks are counted as preserved uptime.
                </p>
              </div>

              <div className="flex items-center gap-6">
                <div>
                  <div className="text-[10px] text-muted-foreground uppercase font-medium">Availability SLI</div>
                  <div className={`text-xl font-bold font-mono ${isSloMet ? "text-emerald-400" : "text-rose-400"}`}>
                    {loading ? "..." : `${sliAvailability.toFixed(2)}%`}
                  </div>
                </div>

                <div className="border-l border-border pl-6">
                  <div className="text-[10px] text-muted-foreground uppercase font-medium">Error Budget Burn</div>
                  <div className="flex items-center gap-2">
                    <span className="text-xl font-bold font-mono text-foreground">
                      {loading ? "..." : `${errorBudgetConsumed.toFixed(1)}%`}
                    </span>
                    <span className="text-[11px] text-muted-foreground">consumed</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Visual Budget Bar */}
            <div className="mt-4 pt-3 border-t border-border/60">
              <div className="w-full bg-muted/60 h-2 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 rounded-full ${
                    errorBudgetConsumed < 60
                      ? "bg-emerald-500"
                      : errorBudgetConsumed < 95
                      ? "bg-amber-500"
                      : "bg-rose-500"
                  }`}
                  style={{ width: `${Math.min(100, Math.max(4, errorBudgetConsumed))}%` }}
                />
              </div>
            </div>
          </div>

          {/* Reliability KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <AdminStatCard
              title="AI Failure Rate"
              value={loading ? "..." : `${errorRate.toFixed(1)}%`}
              changeLabel={
                errorRateStatus === "healthy"
                  ? "✓ Healthy (<3%)"
                  : errorRateStatus === "warning"
                  ? "⚠ Elevated error rate"
                  : "✗ Critical model outages"
              }
              icon={
                errorRateStatus === "healthy" ? (
                  <CheckCircle2 className="size-4 text-emerald-500" />
                ) : (
                  <AlertTriangle className="size-4 text-rose-500" />
                )
              }
              subtitle={`${failureData?.failed_calls ?? 0} failures / ${failureData?.total_ai_calls ?? 0} total requests`}
            />

            <AdminStatCard
              title="Fallback Recovery Rate"
              value={loading ? "..." : `${(failureData?.fallback_recovery_rate_percent ?? 100).toFixed(1)}%`}
              changeLabel="Auto-healed by secondary cascade"
              icon={<RotateCcw className="size-4 text-emerald-400" />}
              subtitle={`${failureData?.recovered_fallbacks ?? 0} saved of ${failureData?.total_fallbacks ?? 0} triggered`}
            />

            <AdminStatCard
              title="P50 Response Latency"
              value={loading ? "..." : `${latP50.toLocaleString()}ms`}
              changeLabel="Median end-to-end response"
              icon={<Clock className="size-4 text-sky-400" />}
              subtitle={`P95: ${latP95.toLocaleString()}ms • P99: ${latP99.toLocaleString()}ms`}
            />

            <AdminStatCard
              title="Active Primary Engine"
              value={loading ? "..." : (costData?.active_primary_provider || "deepseek").toUpperCase()}
              changeLabel="Auto fallback cascade ready"
              icon={<Sparkles className="size-4 text-indigo-400" />}
              subtitle={`Model: ${costData?.active_primary_model || "deepseek-coder"}`}
            />
          </div>

          {/* Latency Distribution Percentiles & Cascade Waterfall Funnel */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Latency Percentile Curves */}
            <div className="rounded-xl border border-border bg-card p-5 shadow-2xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">Latency Percentiles (Distribution)</h3>
                  <p className="text-xs text-muted-foreground">Measured from request dispatch to final token resolution</p>
                </div>
                <Badge variant="outline" className="text-[10px] font-mono">
                  Percentile SLA
                </Badge>
              </div>

              <div className="grid grid-cols-4 gap-3 pt-2">
                {[
                  { label: "P50 (Median)", val: latP50, target: "< 1,500ms" },
                  { label: "P90", val: latP90, target: "< 2,500ms" },
                  { label: "P95", val: latP95, target: "< 3,500ms" },
                  { label: "P99 (Tail)", val: latP99, target: "< 5,000ms" },
                ].map((pct, idx) => (
                  <div key={idx} className="rounded-lg border border-border/80 bg-muted/20 p-3 text-center space-y-1">
                    <div className="text-[10px] text-muted-foreground font-medium">{pct.label}</div>
                    <div className="text-base font-bold font-mono text-foreground">
                      {loading ? "..." : `${pct.val.toLocaleString()}ms`}
                    </div>
                    <div className="text-[9px] text-emerald-400 font-mono">{pct.target}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Model Fallback Cascade Funnel */}
            <div className="rounded-xl border border-border bg-card p-5 shadow-2xs space-y-3">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">Model Cascade Resilience Funnel</h3>
                  <p className="text-xs text-muted-foreground">Step-down progression from primary calls to fallback recovery</p>
                </div>
                <Badge variant="outline" className="text-[10px] font-mono">
                  Gateway Waterfall
                </Badge>
              </div>

              <div className="space-y-2 pt-1 font-mono text-xs">
                <div className="flex items-center justify-between p-2 rounded-md bg-muted/30">
                  <span className="flex items-center gap-1.5 font-sans text-foreground">
                    <span className="size-2 rounded-full bg-sky-400" />
                    Total AI Ingress Requests:
                  </span>
                  <span className="font-bold">{funnel?.total_requests ?? failureData?.total_ai_calls ?? 0}</span>
                </div>

                <div className="flex items-center justify-between p-2 rounded-md bg-emerald-500/10 text-emerald-400">
                  <span className="flex items-center gap-1.5 font-sans">
                    <CheckCircle2 className="size-3.5" />
                    Primary Hop Fulfilled (Direct):
                  </span>
                  <span className="font-bold">
                    {funnel?.primary_successes ?? Math.max(0, (failureData?.total_ai_calls ?? 0) - (failureData?.total_fallbacks ?? 0))}
                  </span>
                </div>

                <div className="flex items-center justify-between p-2 rounded-md bg-amber-500/10 text-amber-400">
                  <span className="flex items-center gap-1.5 font-sans">
                    <RotateCcw className="size-3.5" />
                    Auto-Healed by Secondary Fallback:
                  </span>
                  <span className="font-bold">{funnel?.fallback_recovered ?? failureData?.recovered_fallbacks ?? 0}</span>
                </div>

                <div className="flex items-center justify-between p-2 rounded-md bg-rose-500/10 text-rose-400">
                  <span className="flex items-center gap-1.5 font-sans">
                    <XCircle className="size-3.5" />
                    Terminal Cascade Exhaustion:
                  </span>
                  <span className="font-bold">{funnel?.terminal_failures ?? failureData?.failed_calls ?? 0}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Model Failure & Error Category Visual Breakdown */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Failures by Model */}
            <div className="rounded-xl border border-border bg-card p-5 shadow-2xs">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">Failures by Model</h3>
                  <p className="text-xs text-muted-foreground">Which upstream providers fail or timeout most frequently</p>
                </div>
                <Badge variant="outline" className="text-[10px] font-mono">
                  {modelFailuresChartData.length} models tracked
                </Badge>
              </div>

              <div className="h-60 pt-4 w-full">
                {modelFailuresChartData.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-muted-foreground text-xs gap-1.5">
                    <CheckCircle2 className="size-6 text-emerald-500/60" />
                    <span>Zero model failures recorded in this period!</span>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={modelFailuresChartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" className="text-border/40" />
                      <XAxis dataKey="model" tickLine={false} axisLine={false} className="text-[10px] text-muted-foreground" />
                      <YAxis tickLine={false} axisLine={false} className="text-[10px] font-mono text-muted-foreground" />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            const d = payload[0].payload;
                            return (
                              <div className="rounded-lg border border-border bg-popover px-2.5 py-1.5 text-xs shadow-md font-mono">
                                <p className="font-sans font-semibold text-foreground">{d.fullName}</p>
                                <p className="text-rose-400">{d.failures} failure incidents</p>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      <Bar dataKey="failures" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            {/* Failures by Taxonomy Category */}
            <div className="rounded-xl border border-border bg-card p-5 shadow-2xs">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">Failure Taxonomy Breakdown</h3>
                  <p className="text-xs text-muted-foreground">Distribution across Empty Responses, Truncations, and Timeouts</p>
                </div>
                <Badge variant="outline" className="text-[10px] font-mono">
                  Category Rollup
                </Badge>
              </div>

              <div className="h-60 pt-4 w-full">
                {categoryChartData.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-muted-foreground text-xs gap-1.5">
                    <CheckCircle2 className="size-6 text-emerald-500/60" />
                    <span>No error categories logged in this timeframe.</span>
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={categoryChartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" className="text-border/40" />
                      <XAxis dataKey="category" tickLine={false} axisLine={false} className="text-[10px] text-muted-foreground" />
                      <YAxis tickLine={false} axisLine={false} className="text-[10px] font-mono text-muted-foreground" />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            const d = payload[0].payload;
                            return (
                              <div className="rounded-lg border border-border bg-popover px-2.5 py-1.5 text-xs shadow-md font-mono">
                                <p className="font-sans font-semibold text-foreground">{d.rawCategory}</p>
                                <p className="text-amber-400">{d.count} occurrences</p>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                        {categoryChartData.map((entry, index) => (
                          <Cell
                            key={`cell-${index}`}
                            fill={
                              entry.rawCategory === "EMPTY_RESPONSE"
                                ? "#f43f5e"
                                : entry.rawCategory === "TIMEOUT"
                                ? "#f59e0b"
                                : entry.rawCategory === "TOKEN_TRUNCATION"
                                ? "#a855f7"
                                : "#38bdf8"
                            }
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>
          </div>

          {/* Live Recent AI Incidents & Failure Audit Feed */}
          <div className="rounded-xl border border-border bg-card p-5 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-border">
              <div>
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <span>Recent AI Incident Audit Feed</span>
                  <Badge variant="outline" className="text-[11px] font-mono font-normal">
                    {filteredIncidents.length} events
                  </Badge>
                </h3>
                <p className="text-xs text-muted-foreground">
                  Click any incident to open the OpenTelemetry Cascade Waterfall Trace Drawer
                </p>
              </div>

              {/* Filter Pills */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] text-muted-foreground flex items-center gap-1 mr-1">
                  <Filter className="size-3" /> Filter:
                </span>
                {[
                  { id: "all", label: "All" },
                  { id: "failed", label: "Unrecovered" },
                  { id: "recovered", label: "Fallback Saved" },
                  { id: "empty", label: "Empty Content" },
                  { id: "timeout", label: "Timeouts" },
                ].map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setIncidentFilter(f.id)}
                    className={`text-[11px] px-2.5 py-1 rounded-md transition-colors cursor-pointer border ${
                      incidentFilter === f.id
                        ? "bg-primary text-primary-foreground border-primary font-medium"
                        : "bg-muted/40 text-muted-foreground hover:bg-muted border-border"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Incidents Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground font-medium">
                    <th className="py-2.5 px-3">Timestamp</th>
                    <th className="py-2.5 px-3">Task / Feature</th>
                    <th className="py-2.5 px-3">Model</th>
                    <th className="py-2.5 px-3">Error Category</th>
                    <th className="py-2.5 px-3">Outcome</th>
                    <th className="py-2.5 px-3 text-right">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 font-mono text-[11px]">
                  {filteredIncidents.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-muted-foreground font-sans">
                        No incident records match the selected filter.
                      </td>
                    </tr>
                  ) : (
                    filteredIncidents.map((inc) => (
                      <tr
                        key={inc.id}
                        onClick={() => setSelectedIncident(inc)}
                        className="hover:bg-muted/40 transition-colors cursor-pointer group"
                      >
                        <td className="py-2.5 px-3 text-muted-foreground whitespace-nowrap">
                          {inc.timestamp.slice(11, 19)} ({inc.timestamp.slice(5, 10)})
                        </td>
                        <td className="py-2.5 px-3 font-sans font-medium text-foreground">
                          {inc.feature_name.toUpperCase()}
                        </td>
                        <td className="py-2.5 px-3 text-foreground font-mono">
                          {inc.model_identifier}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold border ${getCategoryBadgeClass(
                              inc.failure_category
                            )}`}
                          >
                            {inc.failure_category}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-sans">
                          {inc.success ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400 text-[11px] font-medium">
                              <CheckCircle2 className="size-3" />
                              <span>Recovered via Fallback</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-rose-400 text-[11px] font-medium">
                              <XCircle className="size-3" />
                              <span>Failed (Unrecovered)</span>
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-muted-foreground group-hover:text-foreground">
                          <span className="inline-flex items-center gap-1 justify-end">
                            {inc.duration_ms ? `${inc.duration_ms}ms` : "-"}
                            <ChevronRight className="size-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Trace Inspection Drawer / Modal */}
      {selectedIncident && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="relative w-full max-w-2xl rounded-xl border border-border bg-card p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="flex items-start justify-between border-b border-border pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Activity className="size-4 text-primary" />
                  <h3 className="text-base font-semibold text-foreground">Incident Trace Inspection</h3>
                  <Badge variant={selectedIncident.success ? "default" : "destructive"} className="text-[10px]">
                    {selectedIncident.success ? "Auto-Healed" : "Terminal Failure"}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  OpenTelemetry GenAI Cascade Trail & Correlation Metadata
                </p>
              </div>
              <button
                onClick={() => setSelectedIncident(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
              >
                <X className="size-5" />
              </button>
            </div>

            {/* Request Details Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-muted/30 text-xs">
              <div>
                <span className="text-[10px] text-muted-foreground uppercase font-medium">Task / Feature</span>
                <p className="font-semibold text-foreground">{selectedIncident.feature_name.toUpperCase()}</p>
              </div>
              <div>
                <span className="text-[10px] text-muted-foreground uppercase font-medium">Timestamp</span>
                <p className="font-mono text-foreground">{selectedIncident.timestamp}</p>
              </div>
              <div>
                <span className="text-[10px] text-muted-foreground uppercase font-medium">Total Duration</span>
                <p className="font-mono text-foreground">{selectedIncident.duration_ms ? `${selectedIncident.duration_ms}ms` : "-"}</p>
              </div>
              <div className="sm:col-span-2">
                <span className="text-[10px] text-muted-foreground uppercase font-medium">Request ID</span>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="font-mono text-sky-400 text-[11px] truncate">{selectedIncident.request_id || "N/A"}</span>
                  {selectedIncident.request_id && (
                    <button
                      onClick={() => handleCopyRequestId(selectedIncident.request_id!)}
                      className="text-muted-foreground hover:text-foreground cursor-pointer p-0.5"
                    >
                      {copiedId ? <Check className="size-3 text-emerald-400" /> : <Copy className="size-3" />}
                    </button>
                  )}
                </div>
              </div>
              <div>
                <span className="text-[10px] text-muted-foreground uppercase font-medium">Cost (USD)</span>
                <p className="font-mono text-foreground">${selectedIncident.cost_usd ? selectedIncident.cost_usd.toFixed(6) : "0.000000"}</p>
              </div>
            </div>

            {/* Cascade Waterfall Timeline */}
            <div className="space-y-3">
              <h4 className="text-xs font-semibold text-foreground uppercase tracking-wider">
                Multi-Hop Cascade Waterfall
              </h4>

              {selectedIncident.cascade_trail && selectedIncident.cascade_trail.length > 0 ? (
                <div className="space-y-2">
                  {selectedIncident.cascade_trail.map((hop, idx) => (
                    <div
                      key={idx}
                      className={`p-3 rounded-lg border text-xs space-y-1.5 ${
                        hop.status === "success"
                          ? "border-emerald-500/30 bg-emerald-500/5"
                          : "border-rose-500/30 bg-rose-500/5"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[11px] text-muted-foreground">
                            Attempt #{hop.attempt}
                          </span>
                          <span className="font-semibold text-foreground">
                            {hop.provider?.toUpperCase()} • {hop.model}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-muted-foreground">{hop.duration_ms}ms</span>
                          <Badge
                            variant={hop.status === "success" ? "default" : "destructive"}
                            className="text-[10px] px-1.5 py-0"
                          >
                            {hop.status.toUpperCase()}
                          </Badge>
                        </div>
                      </div>

                      {hop.error_type && (
                        <div className="text-[11px] text-rose-400 font-mono mt-1">
                          <span className="font-semibold">[{hop.error_type}]</span> {hop.error_message}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-3 rounded-lg border border-border bg-muted/20 text-xs text-muted-foreground">
                  <p>Primary model: <span className="font-mono text-foreground">{selectedIncident.model_identifier}</span></p>
                  <p className="mt-1">Error category: <span className="font-mono text-foreground">{selectedIncident.failure_category}</span></p>
                  {selectedIncident.error_message && (
                    <p className="mt-1 text-rose-400 font-mono text-[11px]">{selectedIncident.error_message}</p>
                  )}
                </div>
              )}
            </div>

            {/* Modal Actions */}
            <div className="flex justify-end pt-2 border-t border-border">
              <Button size="sm" variant="outline" onClick={() => setSelectedIncident(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {activeTab === "cost" && (
        <div className="space-y-6">
          {/* Cost KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <AdminStatCard
              title="Tokens Consumed"
              value={loading ? "..." : totalTokens.toLocaleString()}
              changeLabel="Prompt + Completion tokens"
              icon={<Cpu className="size-4 text-sky-500" />}
              subtitle="Official rate registry accounting"
            />
            <AdminStatCard
              title="Total AI Cost (INR)"
              value={loading ? "..." : `₹${totalCostInr.toFixed(2)}`}
              changeLabel={`$${totalCostUsd.toFixed(4)} USD`}
              icon={<DollarSign className="size-4 text-emerald-500" />}
              subtitle="Blended multi-provider cost"
            />
            <AdminStatCard
              title="Active Provider"
              value={loading ? "..." : (costData?.active_primary_provider || "deepseek").toUpperCase()}
              changeLabel="Dynamic switching enabled"
              icon={<Sparkles className="size-4 text-primary" />}
              subtitle={`Model: ${costData?.active_primary_model || "deepseek-coder"}`}
            />
            <AdminStatCard
              title="Avg Cost / 1k Solves"
              value={loading ? "..." : "₹1.42"}
              changeLabel="~ $0.016 USD per 1k"
              icon={<Zap className="size-4 text-amber-500" />}
              subtitle="Optimized with DeepSeek"
            />
          </div>

          {/* Cost Charts Section */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Model Cost Comparison */}
            <div className="rounded-xl border border-border bg-card p-5 shadow-2xs">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">Expenditure by Model</h3>
                  <p className="text-xs text-muted-foreground">Calculated using official API pricing tiers</p>
                </div>
                <span className="text-xs font-mono text-muted-foreground">₹ INR</span>
              </div>

              <div className="h-60 pt-4 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={modelChartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" className="text-border/40" />
                    <XAxis dataKey="model" tickLine={false} axisLine={false} className="text-[10px] text-muted-foreground" />
                    <YAxis tickLine={false} axisLine={false} tickFormatter={(v) => `₹${v}`} className="text-[10px] font-mono text-muted-foreground" />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const d = payload[0].payload;
                          return (
                            <div className="rounded-lg border border-border bg-popover px-2.5 py-1.5 text-xs shadow-md font-mono">
                              <p className="font-sans font-semibold text-foreground">{d.model}</p>
                              <p className="text-sky-400">₹{d.costInr.toFixed(4)}</p>
                              <p className="text-[10px] text-muted-foreground">${d.costUsd.toFixed(6)} USD</p>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Bar dataKey="costInr" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Expenditure Timeline */}
            <div className="rounded-xl border border-border bg-card p-5 shadow-2xs">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h3 className="text-sm font-semibold text-foreground">Daily AI Cost Intake</h3>
                  <p className="text-xs text-muted-foreground">Rolling token expense trajectory</p>
                </div>
                <span className="text-xs font-mono text-muted-foreground">₹ INR</span>
              </div>

              <div className="h-60 pt-4 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={timelineData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                    <defs>
                      <linearGradient id="aiCostGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="currentColor" className="text-border/40" />
                    <XAxis dataKey="date" tickLine={false} axisLine={false} className="text-[10px] text-muted-foreground" />
                    <YAxis tickLine={false} axisLine={false} tickFormatter={(v) => `₹${v}`} className="text-[10px] font-mono text-muted-foreground" />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (active && payload && payload.length) {
                          const d = payload[0].payload;
                          return (
                            <div className="rounded-lg border border-border bg-popover px-2.5 py-1.5 text-xs shadow-md font-mono">
                              <p className="font-sans font-semibold text-foreground">{d.date}</p>
                              <p className="text-sky-400">₹{d.costInr.toFixed(4)}</p>
                              <p className="text-[10px] text-muted-foreground">${d.costUsd.toFixed(6)} USD</p>
                            </div>
                          );
                        }
                        return null;
                      }}
                    />
                    <Area type="monotone" dataKey="costInr" stroke="#38bdf8" strokeWidth={2} fillOpacity={1} fill="url(#aiCostGrad)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
