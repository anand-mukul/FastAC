"use client";

import * as React from "react";
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Cpu,
  Play,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  XCircle,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  adminApi,
  AIProviderStatusResponse,
  parseErrorMessage,
  ProviderRouteConfig,
  TopupConfig,
  TopupPack,
} from "@/lib/api";
import { toast } from "sonner";

export default function AdminAIProvidersPage() {
  const [data, setData] = React.useState<AIProviderStatusResponse | null>(null);
  const [priority, setPriority] = React.useState<string[]>([]);
  const [routes, setRoutes] = React.useState<Record<string, ProviderRouteConfig>>({});
  const [heavyEnabled, setHeavyEnabled] = React.useState(true);
  const [topups, setTopups] = React.useState<TopupConfig>({ enabled: false, packs: [] });
  const [refreshing, setRefreshing] = React.useState(false);
  const [savingRouting, setSavingRouting] = React.useState(false);
  const [savingTopups, setSavingTopups] = React.useState(false);
  const [testing, setTesting] = React.useState<string | null>(null);
  const [testResults, setTestResults] = React.useState<
    Record<string, { available: boolean; latency_ms?: number; error?: string }>
  >({});

  const applyRoutingState = (res: AIProviderStatusResponse) => {
    setData(res);
    setPriority(res.priority);
    setRoutes(res.providers);
    setHeavyEnabled(res.heavy_routing_enabled);
  };

  const fetchAll = React.useCallback(async () => {
    try {
      setRefreshing(true);
      const [routingRes, topupRes] = await Promise.all([
        adminApi.getAIProviderStatus(),
        adminApi.getTopups().catch(() => null),
      ]);
      applyRoutingState(routingRes);
      if (topupRes) setTopups(topupRes);
    } catch (err) {
      toast.error(parseErrorMessage(err, "Failed to load AI routing settings."));
    } finally {
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void Promise.resolve().then(() => fetchAll());
  }, [fetchAll]);

  const moveProvider = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= priority.length) return;
    const next = [...priority];
    [next[index], next[nextIdx]] = [next[nextIdx], next[index]];
    setPriority(next);
  };

  const updateRoute = (providerId: string, patch: Partial<ProviderRouteConfig>) => {
    setRoutes((prev) => ({
      ...prev,
      [providerId]: { ...prev[providerId], ...patch },
    }));
  };

  const handleSaveRouting = async () => {
    try {
      setSavingRouting(true);
      const updated = await adminApi.updateAIProvider({
        priority,
        providers: routes,
        heavy_routing_enabled: heavyEnabled,
      });
      applyRoutingState(updated);
      toast.success(`Routing saved. Primary: ${updated.active_provider.toUpperCase()} (${updated.active_model}).`);
    } catch (err) {
      toast.error(parseErrorMessage(err, "Failed to save routing configuration."));
    } finally {
      setSavingRouting(false);
    }
  };

  const handleTest = async (providerId: string) => {
    try {
      setTesting(providerId);
      const model = routes[providerId]?.standard_model;
      const result = await adminApi.testAIProvider(providerId, model);
      setTestResults((prev) => ({
        ...prev,
        [providerId]: {
          available: result.available,
          latency_ms: result.latency_ms,
          error: result.error,
        },
      }));
      if (result.available) {
        toast.success(`${providerId.toUpperCase()} passed in ${result.latency_ms ?? 0}ms.`);
      } else {
        toast.error(`${providerId.toUpperCase()} failed: ${result.error || "Timeout"}`);
      }
    } catch (err) {
      toast.error(parseErrorMessage(err, `Test failed for ${providerId}.`));
    } finally {
      setTesting(null);
    }
  };

  const updatePack = (index: number, patch: Partial<TopupPack>) => {
    setTopups((prev) => ({
      ...prev,
      packs: prev.packs.map((pack, i) => (i === index ? { ...pack, ...patch } : pack)),
    }));
  };

  const addPack = () => {
    if (topups.packs.length >= 6) return;
    setTopups((prev) => ({
      ...prev,
      packs: [
        ...prev.packs,
        { id: `BOOST_${prev.packs.length + 1}`, name: "Boost Pack", requests: 20, price_paise: 1500, active: true },
      ],
    }));
  };

  const removePack = (index: number) => {
    setTopups((prev) => ({
      ...prev,
      packs: prev.packs.filter((_, i) => i !== index),
    }));
  };

  const handleSaveTopups = async () => {
    try {
      setSavingTopups(true);
      const updated = await adminApi.updateTopups(topups);
      setTopups(updated);
      toast.success(updated.enabled ? "Emergency top-up packs enabled and saved." : "Emergency top-up packs saved (disabled).");
    } catch (err) {
      toast.error(parseErrorMessage(err, "Failed to save top-up packs."));
    } finally {
      setSavingTopups(false);
    }
  };

  const providerMap = React.useMemo(() => {
    const map = new Map((data?.available_providers ?? []).map((p) => [p.id, p]));
    return map;
  }, [data]);

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="AI Routing"
        description="Configure failover priority, heavy-model escalation, and optional emergency top-ups."
        breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "AI Routing" }]}
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={fetchAll}
            disabled={refreshing}
            className="h-8 gap-1.5 text-xs"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
        }
      />

      <div className="rounded-xl border border-primary/30 bg-primary/5 p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Sparkles className="size-5" />
            </div>
            <div>
              <span className="text-xs text-muted-foreground block">Active Failover Chain</span>
              <div className="flex flex-wrap items-center gap-1.5 mt-0.5 font-mono text-sm">
                <span className="font-bold text-foreground">
                  {(data?.active_provider || "deepseek").toUpperCase()} ({data?.active_model || "deepseek-flash"})
                </span>
                {priority.length > 1 && (
                  <span className="text-xs text-muted-foreground">
                    · Order: {priority.join(" → ")}
                  </span>
                )}
              </div>
            </div>
          </div>

          <Button size="sm" onClick={handleSaveRouting} disabled={savingRouting || !priority.length} className="h-8 gap-1.5 text-xs">
            <Save className="size-3.5" />
            <span>{savingRouting ? "Saving..." : "Save Routing"}</span>
          </Button>
        </div>
      </div>

      <section className="rounded-xl border border-border bg-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">Failover Priority &amp; Models</h2>
            <p className="text-xs text-muted-foreground">
              Requests try enabled, configured providers from top to bottom. Free tier always uses the standard model.
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer shrink-0">
            <input
              type="checkbox"
              checked={heavyEnabled}
              onChange={(e) => setHeavyEnabled(e.target.checked)}
              className="size-4 accent-primary"
            />
            <span>Tough-question heavy routing</span>
          </label>
        </div>

        <div className="space-y-3">
          {priority.map((providerId, index) => {
            const info = providerMap.get(providerId);
            const route = routes[providerId];
            if (!info || !route) return null;
            const test = testResults[providerId];
            const isTesting = testing === providerId;
            return (
              <div
                key={providerId}
                className="rounded-xl border border-border bg-background/50 p-4 flex flex-col gap-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="inline-flex size-6 items-center justify-center rounded-md bg-muted font-mono text-xs font-semibold text-foreground">
                      {index + 1}
                    </span>
                    <Cpu className="size-4 text-primary shrink-0" />
                    <span className="text-sm font-semibold text-foreground">{info.name}</span>
                    {info.configured ? (
                      <Badge variant="outline" className="font-mono text-xs gap-1 text-success border-emerald-500/30">
                        <CheckCircle2 className="size-3" /> Key OK
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="font-mono text-xs gap-1 text-destructive border-rose-500/30">
                        <XCircle className="size-3" /> Missing Key
                      </Badge>
                    )}
                    {providerId === data?.active_provider && (
                      <Badge variant="default" className="font-mono text-xs">PRIMARY</Badge>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer mr-2">
                      <input
                        type="checkbox"
                        checked={route.enabled}
                        onChange={(e) => updateRoute(providerId, { enabled: e.target.checked })}
                        className="size-4 accent-primary"
                      />
                      <span>Enabled</span>
                    </label>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={`Move ${info.name} up`}
                      disabled={index === 0}
                      onClick={() => moveProvider(index, -1)}
                      className="size-7"
                    >
                      <ArrowUp className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      aria-label={`Move ${info.name} down`}
                      disabled={index === priority.length - 1}
                      onClick={() => moveProvider(index, 1)}
                      className="size-7"
                    >
                      <ArrowDown className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleTest(providerId)}
                      disabled={isTesting || !info.configured}
                      className="h-7 px-2.5 text-xs gap-1"
                    >
                      <Play className={`size-3 ${isTesting ? "animate-spin" : ""}`} />
                      <span>{isTesting ? "Pinging..." : "Test"}</span>
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor={`std-${providerId}`} className="text-xs text-muted-foreground block mb-1">
                      Standard Model
                    </label>
                    <select
                      id={`std-${providerId}`}
                      value={route.standard_model}
                      onChange={(e) => updateRoute(providerId, { standard_model: e.target.value })}
                      className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-mono text-foreground focus:outline-hidden"
                    >
                      {info.standard_models.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`hvy-${providerId}`} className="text-xs text-muted-foreground block mb-1">
                      Heavy Model (Core &amp; AutoPilot tough prompts)
                    </label>
                    <select
                      id={`hvy-${providerId}`}
                      value={route.heavy_model}
                      onChange={(e) => updateRoute(providerId, { heavy_model: e.target.value })}
                      className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-mono text-foreground focus:outline-hidden"
                    >
                      {info.heavy_models.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {test && (
                  <div className="rounded-lg bg-muted/40 px-3 py-2 text-xs font-mono border border-border flex items-center justify-between gap-2">
                    <span className={test.available ? "text-success font-semibold" : "text-destructive font-semibold"}>
                      {test.available ? `Healthy (${test.latency_ms}ms)` : "Probe failed"}
                    </span>
                    {test.error && <span className="text-destructive truncate">{test.error}</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-foreground">Emergency Top-Up Credits</h2>
              <Badge variant={topups.enabled ? "default" : "outline"} className="font-mono text-xs">
                {topups.enabled ? "LIVE" : "OFF"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Keep OFF until demand justifies boost packs. Credits never stack with coupons and use an immutable ledger.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={topups.enabled}
                onChange={(e) => setTopups((prev) => ({ ...prev, enabled: e.target.checked }))}
                className="size-4 accent-primary"
              />
              <span>Enable store</span>
            </label>
            <Button size="sm" onClick={handleSaveTopups} disabled={savingTopups} className="h-8 gap-1.5 text-xs">
              <Save className="size-3.5" />
              <span>{savingTopups ? "Saving..." : "Save Top-Ups"}</span>
            </Button>
          </div>
        </div>

        <div className="space-y-3">
          {topups.packs.map((pack, index) => (
            <div
              key={`${pack.id}-${index}`}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end rounded-lg border border-border bg-background/50 p-3"
            >
              <div className="sm:col-span-2">
                <label className="text-xs text-muted-foreground block mb-1">Pack ID</label>
                <Input
                  value={pack.id}
                  onChange={(e) => updatePack(index, { id: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "") })}
                  className="font-mono text-xs h-8"
                />
              </div>
              <div className="sm:col-span-3">
                <label className="text-xs text-muted-foreground block mb-1">Label</label>
                <Input
                  value={pack.name}
                  onChange={(e) => updatePack(index, { name: e.target.value })}
                  className="text-xs h-8"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs text-muted-foreground block mb-1">Requests</label>
                <Input
                  type="number"
                  min={1}
                  max={1000}
                  value={pack.requests}
                  onChange={(e) => updatePack(index, { requests: Math.max(1, Number(e.target.value) || 1) })}
                  className="font-mono text-xs h-8"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs text-muted-foreground block mb-1">Price (₹)</label>
                <Input
                  type="number"
                  min={1}
                  step="1"
                  value={Math.round(pack.price_paise / 100)}
                  onChange={(e) => updatePack(index, { price_paise: Math.max(100, Math.round((Number(e.target.value) || 1) * 100)) })}
                  className="font-mono text-xs h-8"
                />
              </div>
              <div className="sm:col-span-3 flex items-center justify-between gap-2 pb-1">
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pack.active}
                    onChange={(e) => updatePack(index, { active: e.target.checked })}
                    className="size-4 accent-primary"
                  />
                  <span>Active</span>
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${pack.name}`}
                  onClick={() => removePack(index)}
                  className="size-7 text-destructive hover:text-destructive"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={addPack}
          disabled={topups.packs.length >= 6}
          className="h-8 gap-1.5 text-xs"
        >
          <Plus className="size-3.5" />
          <span>Add Pack</span>
        </Button>
      </section>
    </div>
  );
}
