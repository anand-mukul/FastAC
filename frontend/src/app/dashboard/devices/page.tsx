"use client";

import * as React from "react";
import {
  Laptop,
  Shield,
  RefreshCw,
  Terminal,
  LogOut,
} from "lucide-react";
import {
  devicesApi,
  DeviceItem,
  sessionsApi,
  CustomerSessionItem,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

export default function CustomerDevicesPage() {
  const [devices, setDevices] = React.useState<DeviceItem[]>([]);
  const [sessions, setSessions] = React.useState<CustomerSessionItem[]>([]);
  const [refreshing, setRefreshing] = React.useState(true);
  const [missing, setMissing] = React.useState({devices:false, sessions:false});
  const [revokingId, setRevokingId] = React.useState<string | null>(null);

  const fetchData = React.useCallback(async () => {
    try {
      setRefreshing(true);
      const [devRes, sessRes] = await Promise.allSettled([
        devicesApi.list(),
        sessionsApi.list(),
      ]);

      setMissing({devices:devRes.status === "rejected",sessions:sessRes.status === "rejected"});
      if (devRes.status === "fulfilled") setDevices(devRes.value.filter(d => d.device_id !== "web_portal"));
      if (sessRes.status === "fulfilled") setSessions(sessRes.value);
    } catch {
      setMissing({devices:true,sessions:true});
    } finally {
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void Promise.resolve().then(() => fetchData());
  }, [fetchData]);

  const handleRevokeDevice = async (deviceId: string) => {
    if (!confirm("Are you sure you want to disconnect this device? The extension will be logged out.")) return;
    try {
      setRevokingId(deviceId);
      await devicesApi.revoke(deviceId);
      toast.success("Device disconnected successfully.");
      await fetchData();
    } catch (err: any) {
      toast.error(err.message || "Failed to revoke device");
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      await sessionsApi.revoke(sessionId);
      toast.success("Session terminated.");
      await fetchData();
    } catch (err: any) {
      toast.error(err.message || "Failed to terminate session");
    }
  };

  const handleRevokeAllSessions = async () => {
    if (!confirm("Terminate all other active sessions? You will stay logged in on this browser.")) return;
    try {
      await sessionsApi.revokeAll();
      toast.success("All other sessions terminated.");
      await fetchData();
    } catch (err: any) {
      toast.error(err.message || "Failed to terminate sessions");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/80">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Devices</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            See where you’re signed in and remove devices you no longer use.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={fetchData}
          disabled={refreshing}
          className="h-8 gap-1.5 text-xs self-start sm:self-auto"
        >
          <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
          <span>Refresh</span>
        </Button>
      </div>

      {/* Extension Pairing Helper */}
      <div className="rounded-xl border border-primary/30 bg-primary/5 p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <Terminal className="size-4 text-primary" />
          <h3 className="text-base font-semibold text-foreground">Connecting a new browser</h3>
        </div>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Your first browser signs in right away. If you hit your device limit, use Switch to this browser (2 free switches per 24 hours). Switching a third time in 24 hours requires email approval. Repeated blocked switching attempts pause AI access for two hours.
        </p>
      </div>

      {/* Registered devices List */}
      <div className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div className="flex flex-wrap gap-3 items-center justify-between pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <Laptop className="size-4 text-primary" />
            <h3 className="text-base font-semibold text-foreground">Registered devices</h3>
          </div>
          <span className="font-mono text-sm text-muted-foreground">
            {!missing.devices && !refreshing && devices.filter(d => !d.revoked_at && d.device_status.toUpperCase() === "ACTIVE").length + " active"}
          </span>
        </div>

        <div className="divide-y divide-border/60">
          {missing.devices ? <p className="py-4 text-sm" role="alert">Devices unavailable. Refresh to try again.</p> : refreshing ? <p role="status">Checking devices…</p> : devices.length > 0 ? (
            devices.map((device) => (
              <div key={device.id} className="flex flex-col sm:flex-row sm:items-center justify-between py-3.5 gap-2">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-base font-semibold text-foreground">
                      {device.device_name || "Chrome Extension Client"}
                    </span>
                    <span
                      className={`inline-flex rounded px-1.5 py-0.2 text-xs font-mono  ${
                        device.device_status.toUpperCase() === "ACTIVE"
                          ? "bg-emerald-500/10 text-success"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {device.device_status}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-sm text-muted-foreground font-mono">
                    <span>ID: {device.device_id.slice(0, 16)}...</span>
                    <span>{device.browser_name || "Chrome"} {device.browser_version || ""}</span>
                    <span>Ext: v{device.extension_version || "1.0.0"}</span>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-sm text-muted-foreground font-mono">
                    Last seen: {device.last_seen_at ? new Date(device.last_seen_at).toLocaleDateString("en-IN", {timeZone: "Asia/Kolkata"}) + " IST" : "Unknown"}
                  </span>
                  {device.device_status.toUpperCase() === "ACTIVE" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRevokeDevice(device.device_id)}
                      disabled={revokingId === device.device_id}
                      className="h-7 text-xs text-destructive hover:text-destructive hover:bg-rose-500/10"
                    >
                      {revokingId === device.device_id ? "Disconnecting..." : "Disconnect"}
                    </Button>
                  )}
                </div>
              </div>
            ))
          ) : (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No devices registered yet. Open the FastAC Chrome extension to connect.
            </div>
          )}
        </div>
      </div>

      {/* Active Browser Sessions */}
      <div className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div className="flex flex-wrap gap-3 items-center justify-between pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <Shield className="size-4 text-success" />
            <h3 className="text-base font-semibold text-foreground">Active sessions</h3>
          </div>
          {!missing.sessions && !refreshing && sessions.length > 1 && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleRevokeAllSessions}
              className="h-7 text-xs text-destructive hover:bg-rose-500/10 border-rose-500/30"
            >
              <LogOut className="size-3 mr-1" />
              <span>Sign out others</span>
            </Button>
          )}
        </div>

        <div className="divide-y divide-border/60">
          {missing.sessions ? <p className="py-4 text-sm" role="alert">Sessions unavailable. Refresh to try again.</p> : refreshing ? <p role="status">Checking sessions…</p> : sessions.length > 0 ? (
            sessions.map((sess) => (
              <div key={sess.id} className="flex flex-col sm:flex-row sm:items-center justify-between py-3 gap-2">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-foreground">
                      {sess.browser_name || "Web Workspace Client"}
                    </span>
                    {sess.is_current && (
                      <Badge variant="outline" className="text-xs font-mono text-success border-emerald-500/20 bg-emerald-500/10">
                        Current Session
                      </Badge>
                    )}
                  </div>
                  <span className="text-sm text-muted-foreground font-mono block">
                    Device ID: {sess.device_id}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-sm text-muted-foreground font-mono">
                    Last active: {new Date(sess.last_seen_at).toLocaleTimeString("en-IN", {timeZone: "Asia/Kolkata"}) + " IST"}
                  </span>
                  {!sess.is_current && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRevokeSession(sess.id)}
                      className="h-7 text-xs text-destructive hover:text-destructive hover:bg-rose-500/10"
                    >
                      Revoke
                    </Button>
                  )}
                </div>
              </div>
            ))
          ) : (
            <div className="py-6 text-center text-sm text-muted-foreground">
              No sessions listed.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

