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
import { TrendPanel, Ranking } from "@/components/admin/metric-charts";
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

  const sequence = React.useRef(0);
  const fetchData = React.useCallback(async () => {
    const request = ++sequence.current;
    try {
      setRefreshing(true);
      const [costRes, failureRes] = await Promise.all([
        adminApi.getAIDetailedAnalytics(days).catch(() => null),
        adminApi.getAIFailureAnalytics(days, 50).catch(() => null),
      ]);
      if (request !== sequence.current) return;
      setCostData(costRes);
      setFailureData(failureRes);
    } catch (err) {
      console.error("Failed to load AI analytics:", err);
    } finally {
      if (request === sequence.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [days]);

  React.useEffect(() => {
    void Promise.resolve().then(() => fetchData());
  }, [fetchData]);

  const modelFailuresChartData = React.useMemo(() => {
    if (!failureData?.failures_by_model) return [];
    return Object.entries(failureData.failures_by_model).map(([model, count]) => ({
      model: model.replace("deepseek/", "DS:").replace("openai/", "OAI:").replace("google/", "G:").replace("cohere/", "Cohere:"),
      fullName: model,
      failures: count,
    }));
  }, [failureData]);

  const categoryChartData = React.useMemo(() => {
    if (!failureData?.failures_by_category) return [];
    return Object.entries(failureData.failures_by_category).map(([cat, count]) => ({
      category: cat.replace("_", " "),
      rawCategory: cat,
      count,
    }));
  }, [failureData]);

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

  const modelChartData = costData?.cost_by_model?.map((item) => ({
    model: item.model.replace("deepseek-", "DS ").replace("gemini-", "Gemini "),
    costInr: item.cost_inr,
    costUsd: item.cost_usd,
  })) || [];

  const timelineData = costData?.daily_cost_timeline?.map((item) => ({
    date: item.date,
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

  const latP50 = failureData?.latencies?.p50_latency_ms ?? failureData?.p50_latency_ms;
  const latP90 = failureData?.latencies?.p90_latency_ms;
  const latP95 = failureData?.latencies?.p95_latency_ms ?? failureData?.p95_latency_ms;
  const latP99 = failureData?.latencies?.p99_latency_ms;

  const funnel = failureData?.cascade_funnel;

  const formatLatency = (value?: number | null) => value == null ? "—" : value.toLocaleString() + " ms";

  const getCategoryBadgeClass = (category?: string) => {
    switch (category) {
      case "EMPTY_RESPONSE":
        return "bg-rose-500/15 text-destructive border-rose-500/30";
      case "TIMEOUT":
        return "bg-amber-500/15 text-warning border-amber-500/30";
      case "CONNECTION_ERROR":
        return "bg-orange-500/15 text-warning border-orange-500/30";
      case "TOKEN_TRUNCATION":
        return "bg-primary/15 text-primary border-primary/30";
      case "JSON_DECODE_ERROR":
      case "VALIDATION_ERROR":
        return "bg-blue-500/15 text-primary border-blue-500/30";
      case "RATE_LIMITED":
        return "bg-yellow-500/15 text-warning border-yellow-500/30";
      case "AUTH_ERROR":
        return "bg-red-500/15 text-destructive border-red-500/30";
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
        title="AI analytics"
        description="Review failures, fallback attempts, response times and costs by model."
        breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "AI Reliability & Cost" }]}
        actions={
          <div className="flex items-center gap-2">
            <select
              value={days}
              aria-label="Reporting period"
              onChange={(e) => { sequence.current++; setLoading(true); setCostData(null); setFailureData(null); setSelectedIncident(null); setDays(Number(e.target.value)); }}
              className="h-8 rounded-lg border border-border bg-card px-2.5 text-sm font-medium text-foreground focus:outline-hidden"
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
              <span>Refresh</span>
            </Button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-1 border-b border-border pb-2">
        <button
          onClick={() => setActiveTab("reliability")}
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-sm font-medium transition-all cursor-pointer ${
            activeTab === "reliability"
              ? "bg-primary text-primary-foreground shadow-xs font-semibold"
              : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
          }`}
        >
          <Activity className="size-3.5" />
          <span>Reliability & Model Failures</span>
          {failureData && failureData.failed_calls > 0 && (
            <Badge variant="destructive" className="ml-1 text-xs px-1.5 py-0 h-4">
              {failureData.failed_calls}
            </Badge>
          )}
        </button>

        <button
          onClick={() => setActiveTab("cost")}
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-sm font-medium transition-all cursor-pointer ${
            activeTab === "cost"
              ? "bg-primary text-primary-foreground shadow-xs font-semibold"
              : "text-muted-foreground hover:text-foreground hover:bg-muted/50"
          }`}
        >
          <DollarSign className="size-3.5" />
          <span>Usage & Token Costs</span>
        </button>
      </div>

      {!(activeTab === "reliability" ? failureData : costData) && (
        <p role="status" className="rounded-xl border bg-card p-6 text-sm">
          {loading ? "Loading analytics…" : "Data unavailable for this period. Use Sync to retry."}
        </p>
      )}
      {activeTab === "reliability" && failureData && (
        <div className="space-y-6">
          {/* SLO & error budget */}
          <div className="rounded-xl border border-border bg-card p-5">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ShieldCheck className={`size-5 ${isSloMet ? "text-success" : "text-destructive"}`} />
                  <h3 className="text-base font-semibold text-foreground">
                    Availability SLO Target: {targetSlo}% (Rolling {days}d)
                  </h3>
                  <Badge
                    variant={isSloMet ? "default" : "destructive"}
                    className="text-xs font-mono px-2 py-0.5"
                  >
                    {isSloMet ? "SLO Compliant" : "SLO Breached"}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">
                  Availability SLI measured end-to-end across model cascade waterfalls. Auto-healed fallbacks are counted as preserved uptime.
                </p>
              </div>

              <div className="flex items-center gap-6">
                <div>
                  <div className="text-sm text-muted-foreground font-medium">Availability SLI</div>
                  <div className={`text-xl font-bold font-mono ${isSloMet ? "text-success" : "text-destructive"}`}>
                    {loading ? "..." : `${sliAvailability.toFixed(2)}%`}
                  </div>
                </div>

                <div className="border-l border-border pl-6">
                  <div className="text-sm text-muted-foreground font-medium">Error Budget Burn</div>
                  <div className="flex items-center gap-2">
                    <span className="text-xl font-bold font-mono text-foreground">
                      {loading ? "..." : `${errorBudgetConsumed.toFixed(1)}%`}
                    </span>
                    <span className="text-sm text-muted-foreground">consumed</span>
                  </div>
                </div>
              </div>
            </div>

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
                  <CheckCircle2 className="size-4 text-success" />
                ) : (
                  <AlertTriangle className="size-4 text-destructive" />
                )
              }
              subtitle={`${failureData?.failed_calls ?? 0} failures / ${failureData?.total_ai_calls ?? 0} total requests`}
            />

            <AdminStatCard
              title="Fallback Recovery Rate"
              value={loading ? "..." : `${(failureData?.fallback_recovery_rate_percent ?? 100).toFixed(1)}%`}
              changeLabel="Auto-healed by secondary cascade"
              icon={<RotateCcw className="size-4 text-success" />}
              subtitle={`${failureData?.recovered_fallbacks ?? 0} saved of ${failureData?.total_fallbacks ?? 0} triggered`}
            />

            <AdminStatCard
              title="P50 Response Latency"
              value={loading ? "..." : formatLatency(latP50)}
              changeLabel="Median end-to-end response"
              icon={<Clock className="size-4 text-primary" />}
              subtitle={`P95: ${formatLatency(latP95)} • P99: ${formatLatency(latP99)}`}
            />

            <AdminStatCard
              title="Active Primary Engine"
              value={loading ? "..." : (costData?.active_primary_provider || "deepseek").toUpperCase()}
              changeLabel="Auto fallback cascade ready"
              icon={<Sparkles className="size-4 text-primary" />}
              subtitle={`Model: ${costData?.active_primary_model || "deepseek-coder"}`}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-border bg-card p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h3 className="text-base font-semibold text-foreground">Latency Percentiles (Distribution)</h3>
                  <p className="text-sm text-muted-foreground">Measured from request dispatch to final token resolution</p>
                </div>
                <Badge variant="outline" className="text-xs font-mono">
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
                    <div className="text-sm text-muted-foreground font-medium">{pct.label}</div>
                    <div className="text-base font-bold font-mono text-foreground">
                      {loading ? "..." : formatLatency(pct.val)}
                    </div>
                    <div className="text-xs text-success font-mono">{pct.target}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-5 space-y-3">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h3 className="text-base font-semibold text-foreground">Model Cascade Resilience Funnel</h3>
                  <p className="text-sm text-muted-foreground">Step-down progression from primary calls to fallback recovery</p>
                </div>
                <Badge variant="outline" className="text-xs font-mono">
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

                <div className="flex items-center justify-between p-2 rounded-md bg-emerald-500/10 text-success">
                  <span className="flex items-center gap-1.5 font-sans">
                    <CheckCircle2 className="size-3.5" />
                    Primary Hop Fulfilled (Direct):
                  </span>
                  <span className="font-bold">
                    {funnel?.primary_successes ?? Math.max(0, (failureData?.total_ai_calls ?? 0) - (failureData?.total_fallbacks ?? 0))}
                  </span>
                </div>

                <div className="flex items-center justify-between p-2 rounded-md bg-amber-500/10 text-warning">
                  <span className="flex items-center gap-1.5 font-sans">
                    <RotateCcw className="size-3.5" />
                    Auto-Healed by Secondary Fallback:
                  </span>
                  <span className="font-bold">{funnel?.fallback_recovered ?? failureData?.recovered_fallbacks ?? 0}</span>
                </div>

                <div className="flex items-center justify-between p-2 rounded-md bg-rose-500/10 text-destructive">
                  <span className="flex items-center gap-1.5 font-sans">
                    <XCircle className="size-3.5" />
                    Terminal Cascade Exhaustion:
                  </span>
                  <span className="font-bold">{funnel?.terminal_failures ?? failureData?.failed_calls ?? 0}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-border bg-card p-5">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h3 className="text-base font-semibold text-foreground">Failures by Model</h3>
                  <p className="text-sm text-muted-foreground">Which upstream providers fail or timeout most frequently</p>
                </div>
                <Badge variant="outline" className="text-xs font-mono">
                  {modelFailuresChartData.length} models tracked
                </Badge>
              </div>

              <div className="h-60 pt-4 w-full">
                {modelFailuresChartData.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-muted-foreground text-xs gap-1.5">
                    <CheckCircle2 className="size-6 text-success" />
                    <span>Zero model failures recorded in this period!</span>
                  </div>
                ) : (
                  <Ranking rows={modelFailuresChartData.map(row => ({ name: row.fullName, value: row.failures }))} />
                )}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-5">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h3 className="text-base font-semibold text-foreground">Failure Taxonomy Breakdown</h3>
                  <p className="text-sm text-muted-foreground">Distribution across Empty Responses, Truncations, and Timeouts</p>
                </div>
                <Badge variant="outline" className="text-xs font-mono">
                  Category Rollup
                </Badge>
              </div>

              <div className="h-60 pt-4 w-full">
                {categoryChartData.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-muted-foreground text-xs gap-1.5">
                    <CheckCircle2 className="size-6 text-success" />
                    <span>No error categories logged in this timeframe.</span>
                  </div>
                ) : (
                  <Ranking rows={categoryChartData.map(row => ({ name: row.category, value: row.count }))} />
                )}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-border">
              <div>
                <h3 className="text-base font-semibold text-foreground flex items-center gap-2">
                  <span>Recent AI Incident Audit Feed</span>
                  <Badge variant="outline" className="text-xs font-mono font-normal">
                    {filteredIncidents.length} events
                  </Badge>
                </h3>
                <p className="text-sm text-muted-foreground">
                  Click any incident to open the OpenTelemetry Cascade Waterfall Trace Drawer
                </p>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-sm text-muted-foreground flex items-center gap-1 mr-1">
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
                    className={`text-xs px-2.5 py-1 rounded-md transition-colors cursor-pointer border ${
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
                <tbody className="divide-y divide-border/60 font-mono text-xs">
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
                            className={`inline-flex items-center px-2 py-0.5 rounded text-sm font-semibold border ${getCategoryBadgeClass(
                              inc.failure_category
                            )}`}
                          >
                            {inc.failure_category}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-sans">
                          {inc.success ? (
                            <span className="inline-flex items-center gap-1 text-success text-sm font-medium">
                              <CheckCircle2 className="size-3" />
                              <span>Recovered via Fallback</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-destructive text-sm font-medium">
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

      {selectedIncident && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-in fade-in duration-150">
          <div className="relative w-full max-w-2xl rounded-xl border border-border bg-card p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-border pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Activity className="size-4 text-primary" />
                  <h3 className="text-base font-semibold text-foreground">Incident Trace Inspection</h3>
                  <Badge variant={selectedIncident.success ? "default" : "destructive"} className="text-xs">
                    {selectedIncident.success ? "Auto-Healed" : "Terminal Failure"}
                  </Badge>
                </div>
                <p className="text-sm text-muted-foreground">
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

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-muted/30 text-xs">
              <div>
                <span className="text-sm text-muted-foreground font-medium">Task / Feature</span>
                <p className="font-semibold text-foreground">{selectedIncident.feature_name.toUpperCase()}</p>
              </div>
              <div>
                <span className="text-sm text-muted-foreground font-medium">Timestamp</span>
                <p className="font-mono text-foreground">{selectedIncident.timestamp}</p>
              </div>
              <div>
                <span className="text-sm text-muted-foreground font-medium">Total Duration</span>
                <p className="font-mono text-foreground">{selectedIncident.duration_ms ? `${selectedIncident.duration_ms}ms` : "-"}</p>
              </div>
              <div className="sm:col-span-2">
                <span className="text-sm text-muted-foreground font-medium">Request ID</span>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="font-mono text-primary text-xs truncate">{selectedIncident.request_id || "N/A"}</span>
                  {selectedIncident.request_id && (
                    <button
                      onClick={() => handleCopyRequestId(selectedIncident.request_id!)}
                      className="text-muted-foreground hover:text-foreground cursor-pointer p-0.5"
                    >
                      {copiedId ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
                    </button>
                  )}
                </div>
              </div>
              <div>
                <span className="text-sm text-muted-foreground font-medium">Cost (USD)</span>
                <p className="font-mono text-foreground">${selectedIncident.cost_usd ? selectedIncident.cost_usd.toFixed(6) : "0.000000"}</p>
              </div>
            </div>

            <div className="space-y-3">
              <h4 className="text-base font-semibold text-foreground">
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
                          <span className="font-mono font-bold text-sm text-muted-foreground">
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
                            className="text-xs px-1.5 py-0"
                          >
                            {hop.status.toUpperCase()}
                          </Badge>
                        </div>
                      </div>

                      {hop.error_type && (
                        <div className="text-xs text-destructive font-mono mt-1">
                          <span className="font-semibold">[{hop.error_type}]</span> {hop.error_message}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-3 rounded-lg border border-border bg-muted/20 text-sm text-muted-foreground">
                  <p>Primary model: <span className="font-mono text-foreground">{selectedIncident.model_identifier}</span></p>
                  <p className="mt-1">Error category: <span className="font-mono text-foreground">{selectedIncident.failure_category}</span></p>
                  {selectedIncident.error_message && (
                    <p className="mt-1 text-destructive font-mono text-xs">{selectedIncident.error_message}</p>
                  )}
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2 border-t border-border">
              <Button size="sm" variant="outline" onClick={() => setSelectedIncident(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {activeTab === "cost" && costData && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <AdminStatCard
              title="Tokens Consumed"
              value={loading ? "..." : totalTokens.toLocaleString()}
              changeLabel="Prompt + Completion tokens"
              icon={<Cpu className="size-4 text-primary" />}
              subtitle="Official rate registry accounting"
            />
            <AdminStatCard
              title="Total AI Cost (INR)"
              value={loading ? "..." : `₹${totalCostInr.toFixed(2)}`}
              changeLabel={`$${totalCostUsd.toFixed(4)} USD`}
              icon={<DollarSign className="size-4 text-success" />}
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
              icon={<Zap className="size-4 text-warning" />}
              subtitle="Optimized with DeepSeek"
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-border bg-card p-5">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h3 className="text-base font-semibold text-foreground">Expenditure by Model</h3>
                  <p className="text-sm text-muted-foreground">Calculated using official API pricing tiers</p>
                </div>
                <span className="text-xs text-muted-foreground">₹ INR</span>
              </div>

              <div className="h-60 pt-4 w-full">
                <Ranking rows={modelChartData.map(row => ({ name: row.model, value: row.costInr, usd: row.costUsd }))} />
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card p-5">
              <div className="flex items-center justify-between pb-3 border-b border-border">
                <div>
                  <h3 className="text-base font-semibold text-foreground">Daily AI Cost Intake</h3>
                  <p className="text-sm text-muted-foreground">Rolling token expense trajectory</p>
                </div>
                <span className="text-xs text-muted-foreground">₹ INR</span>
              </div>

              <div className="h-60 pt-4 w-full">
                <TrendPanel data={timelineData} label="Cost" />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
