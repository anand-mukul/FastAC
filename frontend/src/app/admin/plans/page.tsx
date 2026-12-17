"use client";

import * as React from "react";
import { Check, Pencil, RefreshCw } from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PLAN_CORE_PASS, PlanItem, parseErrorMessage, subscriptionApi } from "@/lib/api";
import { toast } from "sonner";

export default function AdminPlansPage() {
  const [plans, setPlans] = React.useState<PlanItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [editingPlan, setEditingPlan] = React.useState<PlanItem | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [formPriceInr, setFormPriceInr] = React.useState("0");
  const [formQuota, setFormQuota] = React.useState("5");
  const [formDevices, setFormDevices] = React.useState("1");
  const [formSessions, setFormSessions] = React.useState("1");
  const [formEntitlements, setFormEntitlements] = React.useState("");

  const loadPlans = React.useCallback(async () => {
    try {
      setRefreshing(true);
      const data = await subscriptionApi.getPlans();
      setPlans(data);
    } catch (err) {
      console.error("Failed to fetch subscription plans:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void Promise.resolve().then(() => loadPlans());
  }, [loadPlans]);

  const openEditor = (plan: PlanItem) => {
    setEditingPlan(plan);
    setFormPriceInr(String(Math.round(plan.price / 100)));
    setFormQuota(String(plan.ai_usage_limit));
    setFormDevices(String(plan.device_limit));
    setFormSessions(String(plan.concurrent_session_limit));
    setFormEntitlements((plan.feature_entitlements || []).join(", "));
  };

  const handleSavePlan = async () => {
    if (!editingPlan) return;
    setSaving(true);
    try {
      const ents = formEntitlements
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const updated = await subscriptionApi.updatePlan(editingPlan.id, {
        price: Math.max(0, Math.round(Number(formPriceInr) * 100)),
        ai_usage_limit: Math.max(1, Number(formQuota) || editingPlan.ai_usage_limit),
        device_limit: Math.max(1, Number(formDevices) || editingPlan.device_limit),
        concurrent_session_limit: Math.max(1, Number(formSessions) || editingPlan.concurrent_session_limit),
        feature_entitlements: ents,
      });
      setPlans((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      toast.success(`Updated ${updated.name} configuration.`);
      setEditingPlan(null);
    } catch (err) {
      toast.error(parseErrorMessage(err, "Failed to update plan."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Subscription Plans & Quotas"
        description="Live database-backed pricing tiers, device limits, and server-side feature entitlement matrices."
        breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Plans" }]}
        badge={`${plans.length} Active Tiers`}
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={loadPlans}
            disabled={refreshing}
            className="h-8 gap-1.5 text-xs"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>Sync</span>
          </Button>
        }
      />

      {loading ? (
        <div className="flex h-48 items-center justify-center rounded-xl border border-border bg-card text-xs text-muted-foreground">
          Loading subscription plans...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {plans.map((plan) => {
            const isRecommended = plan.id === PLAN_CORE_PASS;
            const priceInr = Math.round(plan.price / 100);
            return (
              <div
                key={plan.id}
                className={`rounded-xl border bg-card p-6 flex flex-col justify-between shadow-2xs relative ${
                  isRecommended ? "border-primary shadow-sm" : "border-border"
                }`}
              >
                {isRecommended && (
                  <span className="absolute -top-2.5 right-6 rounded-full bg-primary px-2.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
                    Most Popular
                  </span>
                )}

                <div>
                  <div className="flex items-center justify-between pb-3 border-b border-border">
                    <h3 className="text-base font-semibold text-foreground">{plan.name}</h3>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {plan.id}
                    </Badge>
                  </div>

                  <div className="mt-4 flex items-baseline gap-1.5">
                    <span className="text-3xl font-bold font-mono text-foreground">
                      ₹{priceInr}
                    </span>
                    <span className="text-xs text-muted-foreground font-mono">
                      / {plan.billing_interval}
                    </span>
                  </div>

                  {/* Resource Quota Grid */}
                  <div className="mt-5 grid grid-cols-3 gap-2 rounded-lg bg-muted/30 p-2.5 text-center text-xs border border-border/50">
                    <div>
                      <span className="text-[10px] text-muted-foreground block">Daily Solves</span>
                      <span className="font-mono font-bold text-foreground">{plan.ai_usage_limit}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-muted-foreground block">Devices</span>
                      <span className="font-mono font-bold text-foreground">{plan.device_limit}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-muted-foreground block">Sessions</span>
                      <span className="font-mono font-bold text-foreground">{plan.concurrent_session_limit}</span>
                    </div>
                  </div>

                  {/* Features List */}
                  <div className="mt-5 space-y-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Entitlements
                    </span>
                    <ul className="space-y-2 text-xs text-muted-foreground pt-1">
                      {(plan.feature_entitlements || []).map((feat, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <Check className="size-3.5 text-emerald-500 shrink-0 mt-0.5" />
                          <span className="text-foreground/90">{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="mt-6 pt-4 border-t border-border flex items-center justify-between text-xs text-muted-foreground font-mono">
                  <span className="font-semibold text-foreground">
                    {plan.active ? "Active • Razorpay" : "Inactive"}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openEditor(plan)}
                    className="h-7 gap-1.5 text-xs"
                  >
                    <Pencil className="size-3" />
                    <span>Edit</span>
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={!!editingPlan} onOpenChange={(open) => !open && setEditingPlan(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit {editingPlan?.name}</DialogTitle>
            <DialogDescription>
              Changes take effect immediately across API quotas and Razorpay checkout.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 py-2 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-muted-foreground block mb-1">Price (INR)</label>
                <Input type="number" min={0} value={formPriceInr} onChange={(e) => setFormPriceInr(e.target.value)} />
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Daily Quota</label>
                <Input type="number" min={1} value={formQuota} onChange={(e) => setFormQuota(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-muted-foreground block mb-1">Device Limit</label>
                <Input type="number" min={1} value={formDevices} onChange={(e) => setFormDevices(e.target.value)} />
              </div>
              <div>
                <label className="text-muted-foreground block mb-1">Concurrent Sessions</label>
                <Input type="number" min={1} value={formSessions} onChange={(e) => setFormSessions(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="text-muted-foreground block mb-1">Entitlements (comma-separated)</label>
              <Input value={formEntitlements} onChange={(e) => setFormEntitlements(e.target.value)} className="font-mono text-[11px]" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingPlan(null)} disabled={saving}>Cancel</Button>
            <Button onClick={handleSavePlan} disabled={saving}>{saving ? "Saving..." : "Save Changes"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

