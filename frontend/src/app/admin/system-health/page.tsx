"use client";

import * as React from "react";
import {
  Database,
  Cpu,
  RefreshCw,
  CheckCircle2,
  Zap,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { AdminStatCard } from "@/components/admin/admin-stat-card";
import { Button } from "@/components/ui/button";
import { adminApi, AdminSystemHealthResponse } from "@/lib/api";

export default function AdminSystemHealthPage() {
  const [health, setHealth] = React.useState<AdminSystemHealthResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);

  const fetchHealth = React.useCallback(async () => {
    try {
      setRefreshing(true);
      const data = await adminApi.getSystemHealth();
      setHealth(data);
    } catch (err) {
      setHealth(null);
      console.error("Failed to load system health:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void Promise.resolve().then(() => fetchHealth());
  }, [fetchHealth]);

  const dbConnected = health?.database?.connected ?? false;
  const dbPing = health?.database?.ping_ms;
  const redisHealthy = Boolean(health?.redis?.available ?? health?.redis?.connected);
  const redisPing = health?.redis?.latency_ms;
  const aiAvailable = Boolean(health?.ai_providers?.available);
  const aiProviderName = String(health?.ai_providers?.provider || "Primary Gateway");
  const aiModelName = String(health?.ai_providers?.model || "Default Model");
  const aiPing = health?.ai_providers?.latency_ms;

  const services = health
    ? [
        {
          name: "PostgreSQL Database",
          type: "Database / OLTP",
          status: dbConnected ? "Connected" : "Disconnected",
          latency: typeof dbPing === "number" ? `${dbPing}ms` : "—",
          details: dbConnected ? "Async connection pool responsive" : "Database probe failed",
          healthy: dbConnected,
        },
        {
          name: "Redis Working Memory",
          type: "Cache & Rate Limiting",
          status: redisHealthy ? "Operational" : String(health.redis?.status || "Unavailable"),
          latency: typeof redisPing === "number" ? `${redisPing}ms` : "—",
          details: String(health.redis?.mode || health.redis?.backend || (redisHealthy ? "Connected" : "Fallback / offline")),
          healthy: redisHealthy,
        },
        {
          name: `AI Provider Gateway (${aiProviderName})`,
          type: "AI Gateway",
          status: aiAvailable ? "Active" : "Unavailable",
          latency: typeof aiPing === "number" ? `${aiPing}ms` : "—",
          details: health.ai_providers?.error ? String(health.ai_providers.error) : `Model: ${aiModelName}`,
          healthy: aiAvailable,
        },
        {
          name: "Live Operational Queues",
          type: "Sessions & Support",
          status: "Tracked",
          latency: "SQL",
          details: `${health.active_sessions_count} active sessions • ${health.unresolved_tickets_count} open tickets • ${health.pending_feedback_count} pending feedback`,
          healthy: dbConnected,
        },
      ]
    : [];

  if (!loading && !health) return (
    <section role="alert" className="space-y-4 rounded-xl border bg-card p-6">
      <h1 className="text-xl font-semibold">System health unavailable</h1>
      <p>The last check failed. Service status is unknown.</p>
      <Button disabled={refreshing} onClick={fetchHealth}>Retry</Button>
    </section>
  );

  const healthyCount = services.filter((s) => s.healthy).length;

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="System health"
        description="Check connectivity, latency and service availability."
        breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "System Health" }]}
        badge={loading ? "Checking..." : health?.status === "healthy" ? "All systems operational" : "Attention needed"}
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={fetchHealth}
            disabled={refreshing}
            className="h-8 gap-1.5 text-xs"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>Refresh checks</span>
          </Button>
        }
      />

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <AdminStatCard
          title="Overall Platform Status"
          value={loading ? "..." : health?.status === "healthy" ? "Healthy" : (health?.status ?? "Unknown")}
          changeLabel={health ? `Last probe ${new Date(health.timestamp).toLocaleTimeString()}` : "Awaiting probe"}
          icon={<CheckCircle2 className={`size-4 ${health?.status === "healthy" ? "text-success" : "text-warning"}`} />}
          subtitle={`${healthyCount} / ${services.length || 0} probes healthy`}
        />
        <AdminStatCard
          title="PostgreSQL Ping"
          value={loading ? "..." : typeof dbPing === "number" ? `${dbPing}ms` : "N/A"}
          changeLabel={dbConnected ? "Pool responsive" : "Probe degraded"}
          icon={<Database className="size-4 text-primary" />}
          subtitle={dbConnected ? "SQL select(1) passed" : "Database unreachable"}
        />
        <AdminStatCard
          title="Redis Cache"
          value={loading ? "..." : redisHealthy ? (typeof redisPing === "number" ? `${redisPing}ms` : "Online") : "Offline"}
          changeLabel={String(health?.redis?.mode || health?.redis?.backend || "Working memory")}
          icon={<Zap className="size-4 text-warning" />}
          subtitle={redisHealthy ? "Task state & rate limits" : "Using local fallback"}
        />
        <AdminStatCard
          title="AI Provider Gateway"
          value={loading ? "..." : aiAvailable ? aiProviderName : "Degraded"}
          changeLabel={aiModelName}
          icon={<Cpu className="size-4 text-success" />}
          subtitle={`${health?.active_sessions_count ?? 0} active user sessions`}
        />
      </div>

      {/* Services Diagnostics Table */}
      <div className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-border">
          <h3 className="text-base font-semibold text-foreground">Infrastructure Component Probes</h3>
          <span className="text-xs text-muted-foreground">
            {loading ? "Running probes..." : `${healthyCount} / ${services.length} Systems Healthy`}
          </span>
        </div>

        <div className="divide-y divide-border/60">
          {services.map((svc, i) => (
            <div key={i} className="flex flex-col sm:flex-row sm:items-center justify-between py-3.5 gap-2">
              <div className="flex items-center gap-3">
                <div className={`size-2.5 rounded-full shrink-0 ${svc.healthy ? "bg-emerald-500" : "bg-amber-500"}`} />
                <div>
                  <span className="text-base font-semibold text-foreground block">{svc.name}</span>
                  <span className="text-sm text-muted-foreground font-mono">{svc.details}</span>
                </div>
              </div>

              <div className="flex items-center gap-4 text-xs font-mono">
                <span className="text-muted-foreground">{svc.type}</span>
                <span className="text-muted-foreground">{svc.latency}</span>
                <span
                  className={`inline-flex rounded px-2 py-0.5 text-sm font-semibold  ${
                    svc.healthy ? "bg-emerald-500/10 text-success" : "bg-amber-500/10 text-warning"
                  }`}
                >
                  {svc.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

