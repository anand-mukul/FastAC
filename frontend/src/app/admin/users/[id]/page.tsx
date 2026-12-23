"use client";
import { formatAdminDate } from "@/lib/admin-time";
import { useAuth } from "@/lib/auth-context";
import { canManageUsers } from "@/lib/permissions";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Ban,
  UserCheck,
  UserX,
  Send,
  AlertCircle,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  adminApi,
  AdminUserDetails,
} from "@/lib/api";

export default function AdminUserDetailPage() {
  const params = useParams();
  const router = useRouter();
  const userId = params?.id as string;

  const [data, setData] = React.useState<AdminUserDetails | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [noteText, setNoteText] = React.useState("");
  const [submittingNote, setSubmittingNote] = React.useState(false);
  const operator = useAuth().user;
  const canEdit = operator?.id !== userId && canManageUsers(operator?.role) && (data?.user.role === "USER" || operator?.role === "ADMIN");
  const [activeTab, setActiveTab] = React.useState<"overview" | "subscription" | "payments" | "devices" | "notes">("overview");

  const loadUser = React.useCallback(async () => {
    if (!userId) return;
    try {
      setLoading(true);
      const res = await adminApi.getUserDetails(userId);
      setData(res);
    } catch (err) {
      console.error("Failed to fetch user details:", err);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  React.useEffect(() => {
    void Promise.resolve().then(() => loadUser());
  }, [loadUser]);

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim() || !userId) return;
    try {
      setSubmittingNote(true);
      await adminApi.addUserNote(userId, noteText.trim());
      setNoteText("");
      await loadUser();
    } catch (err) {
      console.error("Failed to add admin note:", err);
    } finally {
      setSubmittingNote(false);
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    try {
      await adminApi.revokeUserDevice(userId, deviceId);
      await loadUser();
    } catch (err) {
      console.error("Failed to revoke device:", err);
    }
  };

  const handleSuspendToggle = async () => {
    if (!data) return;
    const isCurrentlySuspended = (data.user.account_status || "").toUpperCase() === "SUSPENDED";
    try {
      if (isCurrentlySuspended) {
        await adminApi.reactivateUser(userId);
      } else {
        await adminApi.suspendUser(userId, "Admin manual suspension");
      }
      await loadUser();
    } catch (err) {
      console.error("Failed to toggle suspension:", err);
    }
  };

  const handleBanToggle = async () => {
    if (!data) return;
    const isCurrentlyBanned = (data.user.account_status || "").toUpperCase() === "DISABLED" || (data.user.account_status || "").toUpperCase() === "BANNED";
    try {
      if (isCurrentlyBanned) {
        await adminApi.unbanUser(userId);
      } else {
        await adminApi.banUser(userId, "Admin manual ban");
      }
      await loadUser();
    } catch (err) {
      console.error("Failed to toggle ban:", err);
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="text-sm text-muted-foreground animate-pulse">Loading customer profile...</div>
      </div>
    );
  }

  if (!data || !data.user) {
    return (
      <div className="rounded-xl border border-border bg-card p-8 text-center space-y-4">
        <AlertCircle className="mx-auto size-8 text-destructive" />
        <h3 className="text-base font-semibold text-foreground">User Not Found</h3>
        <p className="text-sm text-muted-foreground">The requested user ID does not exist or has been removed.</p>
        <Button variant="outline" size="sm" onClick={() => router.push("/admin/users")}>
          Back to Users
        </Button>
      </div>
    );
  }

  const user = data.user;
  const sub = data.active_subscription || data.subscription || null;
  const isSuspended = (user.account_status || "").toUpperCase() === "SUSPENDED";
  const isBanned = (user.account_status || "").toUpperCase() === "DISABLED" || (user.account_status || "").toUpperCase() === "BANNED";

  return (
    <div className="space-y-6">
      {/* Top Header & Breadcrumb */}
      <div>
        <Link
          href="/admin/users"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-3 transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          <span>Back to Customers</span>
        </Link>
        <AdminPageHeader
          title={user.display_name || user.email}
          description={`Customer ID: ${user.id}`}
          badge={user.account_status.toLowerCase().replaceAll("_"," ")}
          actions={canEdit &&
            <div className="flex items-center gap-2">
              <Button
                variant={isSuspended ? "default" : "outline"}
                size="sm"
                onClick={handleSuspendToggle}
                className="h-8 gap-1.5 text-xs"
              >
                {isSuspended ? <UserCheck className="size-3.5" /> : <UserX className="size-3.5" />}
                <span>{isSuspended ? "Reactivate" : "Suspend"}</span>
              </Button>
              <Button
                variant={isBanned ? "default" : "destructive"}
                size="sm"
                onClick={()=>{if(window.confirm((isBanned ? "Restore access for " : "Ban and sign out ") + user.email + "?")) void handleBanToggle();}}
                className="h-8 gap-1.5 text-xs"
              >
                <Ban className="size-3.5" />
                <span>{isBanned ? "Lift Ban" : "Ban User"}</span>
              </Button>
            </div>
          }
        />
      </div>

      {/* Navigation Tabs */}
      <div className="flex overflow-x-auto whitespace-nowrap border-b border-border space-x-6 text-sm font-medium">
        {[
          { key: "overview", label: "Overview" },
          { key: "subscription", label: "Subscription & Quotas" },
          ...(data.payments ? [{ key: "payments", label: `Payments (${data.payments.length})` }] : []),
          { key: "devices", label: `Devices (${data.devices?.length || 0})` },
          { key: "notes", label: `Admin Notes (${data.notes?.length || 0})` },
        ].map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key as any)}
            className={`pb-3 transition-colors border-b-2 -mb-px ${
              activeTab === tab.key
                ? "border-primary text-foreground font-semibold"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab: Overview */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="rounded-xl border border-border bg-card p-5 space-y-4">
            <h3 className="text-sm font-semibold text-muted-foreground">Account Information</h3>
            <div className="space-y-3 text-xs">
              <div className="flex justify-between py-1 border-b border-border">
                <span className="text-muted-foreground">Display Name</span>
                <span className="font-medium text-foreground">{user.display_name || "—"}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-border">
                <span className="text-muted-foreground">Email Address</span>
                <span className="font-mono text-foreground">{user.email}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-border">
                <span className="text-muted-foreground">Role</span>
                <Badge variant="outline" className="font-mono text-xs">
                  {user.role.toLowerCase().replaceAll("_"," ")}
                </Badge>
              </div>
              <div className="flex justify-between py-1 border-b border-border">
                <span className="text-muted-foreground">Email Verified</span>
                <span className="font-medium text-foreground">{user.email_verified ? "Yes" : "No"}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-border">
                <span className="text-muted-foreground">Account status</span>
                <span className="font-mono font-semibold text-foreground">{user.account_status.toLowerCase().replaceAll("_"," ")}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-border">
                <span className="text-muted-foreground">Registered At</span>
                <span className="font-mono text-muted-foreground">{formatAdminDate(user.created_at, "full")}</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 space-y-4">
            <h3 className="text-sm font-semibold text-muted-foreground">Live Telemetry</h3>
            <div className="space-y-3 text-xs">
              <div className="flex justify-between py-1 border-b border-border">
                <span className="text-muted-foreground">Active Sessions</span>
                <span className="font-mono font-medium text-foreground">{(data.sessions || data.active_sessions || []).filter((s) => (s.session_status || 'ACTIVE').toUpperCase() === 'ACTIVE').length} active</span>
              </div>
              <div className="flex justify-between py-1 border-b border-border">
                <span className="text-muted-foreground">Bound Devices</span>
                <span className="font-mono font-medium text-foreground">{data.devices?.filter(d => d.device_status === "ACTIVE").length || 0} active</span>
              </div>
              <div className="flex justify-between py-1 border-b border-border">
                <span className="text-muted-foreground">Current Plan</span>
                <span className="font-mono font-semibold text-primary">{sub?.plan_name || "FREE"}</span>
              </div>
              {data.payments && <div className="flex justify-between py-1 border-b border-border">
                <span className="text-muted-foreground">Payment orders</span>
                <span className="font-mono text-foreground">{data.payments.length}</span>
              </div>}
            </div>
          </div>
        </div>
      )}

      {/* Tab: Subscription */}
      {activeTab === "subscription" && (
        <div className="rounded-xl border border-border bg-card p-6 space-y-6">
          <div className="flex items-center justify-between pb-4 border-b border-border">
            <div>
              <h3 className="text-base font-semibold text-foreground">Active Plan & Entitlements</h3>
              <p className="text-sm text-muted-foreground">Server-enforced quotas for individual customer</p>
            </div>
            <Badge variant="default" className="font-mono">
              {sub?.status?.toLowerCase() || "Inactive"}
            </Badge>
          </div>

          {sub ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="rounded-lg border border-border p-4 bg-muted/20">
                <span className="text-sm text-muted-foreground">Assigned Plan</span>
                <p className="mt-1 text-lg font-bold font-mono text-foreground">{sub.plan_name}</p>
                <span className="text-sm text-muted-foreground">Expires: {sub.current_period_end ? formatAdminDate(sub.current_period_end, "date") : "Never"}</span>
              </div>
              <div className="rounded-lg border border-border p-4 bg-muted/20">
                <span className="text-sm text-muted-foreground">AI Requests Recorded</span>
                <p className="mt-1 text-lg font-bold font-mono text-foreground">{data.ai_requests_count ?? sub.usage_today ?? sub.daily_ai_solves_used ?? 0}</p>
                <span className="text-sm text-muted-foreground">Account total</span>
              </div>
              <div className="rounded-lg border border-border p-4 bg-muted/20">
                <span className="text-sm text-muted-foreground">Device Limit</span>
                <p className="mt-1 text-lg font-bold font-mono text-foreground">{sub.device_limit} Allowed</p>
                <span className="text-sm text-muted-foreground">Extension + Web Client</span>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Customer is on the Free tier.</p>
          )}
          {((data.credit_balance ?? 0) !== 0 || (data.credit_ledger?.length ?? 0) > 0) && (
            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-foreground">Top-Up Credit Ledger</h4>
                <Badge variant="outline" className="font-mono text-xs">
                  Balance: {data.credit_balance ?? 0}
                </Badge>
              </div>
              {data.credit_ledger?.length ? (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-border bg-muted/40 font-mono text-muted-foreground">
                      <tr>
                        <th className="p-2.5">Reason</th>
                        <th className="p-2.5">Delta</th>
                        <th className="p-2.5">Payment</th>
                        <th className="p-2.5">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {data.credit_ledger.map((entry) => (
                        <tr key={entry.id}>
                          <td className="p-2.5 font-mono text-foreground">{entry.reason}</td>
                          <td className={`p-2.5 font-mono font-semibold ${entry.delta > 0 ? "text-success" : "text-destructive"}`}>
                            {entry.delta > 0 ? `+${entry.delta}` : entry.delta}
                          </td>
                          <td className="p-2.5 font-mono text-muted-foreground">{entry.payment_id || "—"}</td>
                          <td className="p-2.5 font-mono text-muted-foreground">{formatAdminDate(entry.created_at, "full")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}

      {/* Tab: Payments */}
      {activeTab === "payments" && data.payments && (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-border bg-muted/40 font-mono text-muted-foreground">
              <tr>
                <th className="p-3">Order ID</th>
                <th className="p-3">Payment ID</th>
                <th className="p-3">Amount</th>
                <th className="p-3">Status</th>
                <th className="p-3">Provider</th>
                <th className="p-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {data.payments?.length ? (
                data.payments.map((p) => (
                  <tr key={p.id} className="hover:bg-muted/20">
                    <td className="p-3 font-mono text-foreground">{p.provider_order_id || p.order_id}</td>
                    <td className="p-3 font-mono text-muted-foreground">{p.provider_payment_id || p.payment_id || "—"}</td>
                    <td className="p-3 font-mono font-semibold text-foreground">₹{p.amount_rupees.toLocaleString()}</td>
                    <td className="p-3">
                      <span className="inline-flex rounded bg-emerald-500/10 px-1.5 py-0.5 text-xs font-mono font-medium text-success">
                        {p.status || p.payment_status}
                      </span>
                    </td>
                    <td className="p-3 font-mono text-muted-foreground">{p.provider}</td>
                    <td className="p-3 font-mono text-muted-foreground">{formatAdminDate(p.created_at, "date")}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-muted-foreground">
                    No payment history recorded for this customer.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab: Devices */}
      {activeTab === "devices" && (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-border bg-muted/40 font-mono text-muted-foreground">
              <tr>
                <th className="p-3">Device ID</th>
                <th className="p-3">Browser / Platform</th>
                <th className="p-3">Extension Version</th>
                <th className="p-3">Status</th>
                <th className="p-3">Last Seen</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {data.devices?.length ? (
                data.devices.map((d) => (
                  <tr key={d.id} className="hover:bg-muted/20">
                    <td className="p-3 font-mono text-foreground">{d.device_id}</td>
                    <td className="p-3 text-muted-foreground">{d.browser_name || "Chrome"} {d.browser_version || ""}</td>
                    <td className="p-3 font-mono text-muted-foreground">{d.extension_version || "1.0.0"}</td>
                    <td className="p-3">
                      <span
                        className={`inline-flex rounded px-1.5 py-0.5 text-xs font-mono  ${
                          (d.device_status || "").toUpperCase() === "ACTIVE"
                            ? "bg-emerald-500/10 text-success"
                            : "bg-rose-500/10 text-destructive"
                        }`}
                      >
                        {d.device_status}
                      </span>
                    </td>
                    <td className="p-3 font-mono text-muted-foreground">
                      {d.last_seen_at ? formatAdminDate(d.last_seen_at, "full") : "Recently"}
                    </td>
                    <td className="p-3 text-right">
                      {canEdit && (d.device_status || "").toUpperCase() === "ACTIVE" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRevokeDevice(d.device_id)}
                          className="h-7 text-xs text-destructive hover:text-destructive"
                        >
                          Revoke
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-muted-foreground">
                    No registered devices found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab: Admin Notes */}
      {activeTab === "notes" && (
        <div className="space-y-4">
          {canEdit && <form onSubmit={handleAddNote} className="flex gap-2">
            <Input
              placeholder="Add an internal note about this user (visible only to administrators)..."
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              className="text-xs flex-1"
            />
            <Button type="submit" size="sm" disabled={submittingNote || !noteText.trim()} className="gap-1.5 text-xs">
              <Send className="size-3.5" />
              <span>{submittingNote ? "Adding..." : "Add Note"}</span>
            </Button>
          </form>}

          <div className="rounded-xl border border-border bg-card divide-y divide-border/60">
            {data.notes?.length ? (
              data.notes.map((n) => (
                <div key={n.id} className="p-4 space-y-1 text-xs">
                  <div className="flex items-center justify-between text-sm text-muted-foreground">
                    <span className="font-mono">Actor: {n.admin_email || (n.admin_id ? `${n.admin_id.slice(0, 8)}...` : "Admin")}</span>
                    <span>{formatAdminDate(n.created_at, "full")}</span>
                  </div>
                  <p className="text-foreground leading-relaxed whitespace-pre-wrap">{n.note}</p>
                </div>
              ))
            ) : (
              <div className="p-8 text-center text-muted-foreground text-xs">
                No admin notes recorded yet.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

