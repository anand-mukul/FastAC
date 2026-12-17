"use client";

import * as React from "react";
import {
  ShieldAlert,
  Megaphone,
  Cpu,
  Save,
  RefreshCw,
  Blocks,
  RotateCcw,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { adminApi, AdminExtensionOTAConfig, AdminPlatformSettings } from "@/lib/api";
import { toast } from "sonner";

export default function AdminSettingsPage() {
  const [settings, setSettings] = React.useState<AdminPlatformSettings | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);

  // Form states
  const [maintenanceMode, setMaintenanceMode] = React.useState(false);
  const [announcementBanner, setAnnouncementBanner] = React.useState("");
  const [dailyCap, setDailyCap] = React.useState(100000);
  const [allowRegistrations, setAllowRegistrations] = React.useState(true);

  // Extension OTA states
  const [otaConfig, setOtaConfig] = React.useState<AdminExtensionOTAConfig | null>(null);
  const [otaSaving, setOtaSaving] = React.useState(false);
  const [otaEnabled, setOtaEnabled] = React.useState(true);
  const [otaLatestVer, setOtaLatestVer] = React.useState("1.0.0");
  const [otaMinVer, setOtaMinVer] = React.useState("1.0.0");
  const [otaDownloadUrl, setOtaDownloadUrl] = React.useState("");
  const [otaAnnouncement, setOtaAnnouncement] = React.useState("");
  const [otaReleaseNotes, setOtaReleaseNotes] = React.useState("");
  const [otaRemapsText, setOtaRemapsText] = React.useState("{}");
  const [otaSelectorsText, setOtaSelectorsText] = React.useState("{}");
  const [otaJsonError, setOtaJsonError] = React.useState<string | null>(null);

  const fetchSettings = React.useCallback(async () => {
    try {
      setRefreshing(true);
      const [data, ota] = await Promise.all([
        adminApi.getSettings(),
        adminApi.getExtensionConfig(),
      ]);
      setSettings(data);
      setMaintenanceMode(data.maintenance_mode);
      setAnnouncementBanner(data.announcement_banner || "");
      setDailyCap(data.daily_ai_request_global_cap);
      setAllowRegistrations(data.allow_new_registrations);

      setOtaConfig(ota);
      setOtaEnabled(ota.is_enabled);
      setOtaLatestVer(ota.latest_version);
      setOtaMinVer(ota.minimum_supported_version);
      setOtaDownloadUrl(ota.download_url || "");
      setOtaAnnouncement(ota.announcement || "");
      setOtaReleaseNotes(ota.release_notes || "");
      setOtaRemapsText(JSON.stringify(ota.model_remaps || {}, null, 2));
      setOtaSelectorsText(JSON.stringify(ota.dom_selectors || {}, null, 2));
      setOtaJsonError(null);
    } catch (err) {
      console.error("Failed to load platform settings:", err);
      toast.error("Failed to load platform or OTA settings");
    } finally {
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void Promise.resolve().then(() => fetchSettings());
  }, [fetchSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      const updated = await adminApi.updateSettings({
        maintenance_mode: maintenanceMode,
        announcement_banner: announcementBanner.trim() || null,
        daily_ai_request_global_cap: Number(dailyCap),
        allow_new_registrations: allowRegistrations,
      });
      setSettings(updated);
      toast.success("Platform settings updated and logged to audit trail!");
    } catch (err: any) {
      toast.error(err.message || "Failed to update settings");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveOta = async (e: React.FormEvent) => {
    e.preventDefault();
    setOtaJsonError(null);
    let parsedRemaps: Record<string, string>;
    let parsedSelectors: Record<string, Record<string, string[]>>;

    try {
      const candidate = JSON.parse(otaRemapsText || "{}");
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
        throw new Error("model_remaps must be a JSON object mapping deprecated IDs to target IDs.");
      }
      parsedRemaps = candidate;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Invalid JSON in model_remaps";
      setOtaJsonError(msg);
      toast.error(msg);
      return;
    }

    try {
      const candidate = JSON.parse(otaSelectorsText || "{}");
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
        throw new Error("dom_selectors must be a JSON object grouped by platform -> selector target -> string[].");
      }
      parsedSelectors = candidate;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Invalid JSON in dom_selectors";
      setOtaJsonError(msg);
      toast.error(msg);
      return;
    }

    try {
      setOtaSaving(true);
      const updated = await adminApi.updateExtensionConfig({
        is_enabled: otaEnabled,
        latest_version: otaLatestVer.trim(),
        minimum_supported_version: otaMinVer.trim(),
        download_url: otaDownloadUrl.trim() || null,
        announcement: otaAnnouncement.trim() || null,
        release_notes: otaReleaseNotes.trim() || null,
        model_remaps: parsedRemaps,
        dom_selectors: parsedSelectors,
      });
      setOtaConfig(updated);
      setOtaRemapsText(JSON.stringify(updated.model_remaps, null, 2));
      setOtaSelectorsText(JSON.stringify(updated.dom_selectors, null, 2));
      toast.success("Extension OTA configuration saved and propagated to Redis!");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to save Extension OTA config";
      setOtaJsonError(msg);
      toast.error(msg);
    } finally {
      setOtaSaving(false);
    }
  };

  const handleResetOtaDefaults = () => {
    if (!otaConfig) return;
    setOtaRemapsText(JSON.stringify(otaConfig.default_model_remaps || {}, null, 2));
    setOtaSelectorsText(JSON.stringify(otaConfig.default_selectors || {}, null, 2));
    setOtaJsonError(null);
    toast.info("Reset selectors & model remaps to built-in defaults (click Save OTA Config to publish).");
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Global Platform Settings"
        description="Emergency switches, broadcast announcements, rate capping, and customer onboarding controls."
        breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Settings" }]}
        badge="Live Production Configuration"
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={fetchSettings}
            disabled={refreshing}
            className="h-8 gap-1.5 text-xs"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>Sync</span>
          </Button>
        }
      />

      <form onSubmit={handleSave} className="space-y-6">
        {/* Maintenance Mode & Safety */}
        <div className="rounded-xl border border-border bg-card p-6 shadow-2xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-border">
            <div className="flex items-center gap-2">
              <ShieldAlert className="size-4 text-amber-500" />
              <h3 className="text-sm font-semibold text-foreground">Maintenance Mode</h3>
            </div>
            {maintenanceMode ? (
              <Badge variant="destructive" className="font-mono text-[10px]">
                MAINTENANCE ACTIVE
              </Badge>
            ) : (
              <Badge variant="outline" className="font-mono text-[10px] text-emerald-500 border-emerald-500/20 bg-emerald-500/10">
                NORMAL OPERATION
              </Badge>
            )}
          </div>

          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <span className="text-xs font-medium text-foreground">Enable Platform Maintenance Mode</span>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                When enabled, non-admin API requests will return 503 Service Unavailable with maintenance instructions. Admin access remains active.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={maintenanceMode}
                onChange={(e) => setMaintenanceMode(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-muted peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500" />
            </label>
          </div>
        </div>

        {/* Global Broadcast Announcement */}
        <div className="rounded-xl border border-border bg-card p-6 shadow-2xs space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-border">
            <Megaphone className="size-4 text-primary" />
            <h3 className="text-sm font-semibold text-foreground">Broadcast Announcement Banner</h3>
          </div>

          <div className="space-y-2 text-xs">
            <label className="font-medium text-foreground">
              Banner Message (Markdown / Plain Text)
            </label>
            <Input
              placeholder="e.g. Scheduled database maintenance will occur this Sunday at 02:00 UTC."
              value={announcementBanner}
              onChange={(e) => setAnnouncementBanner(e.target.value)}
              className="text-xs"
            />
            <span className="text-[11px] text-muted-foreground">
              Leave blank to disable the announcement banner for users.
            </span>
          </div>
        </div>

        {/* AI & Registration Caps */}
        <div className="rounded-xl border border-border bg-card p-6 shadow-2xs space-y-6">
          <div className="flex items-center gap-2 pb-3 border-b border-border">
            <Cpu className="size-4 text-sky-500" />
            <h3 className="text-sm font-semibold text-foreground">AI Quota Safety & Customer Access</h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div className="space-y-2">
              <label className="font-medium text-foreground">
                Global Daily AI Request Hard Cap
              </label>
              <Input
                type="number"
                min="1000"
                step="5000"
                value={dailyCap}
                onChange={(e) => setDailyCap(Number(e.target.value))}
                className="font-mono text-xs"
              />
              <span className="text-[11px] text-muted-foreground">
                Emergency breaker: stops all AI generation if total requests exceed this threshold in a 24h window.
              </span>
            </div>

            <div className="flex items-start justify-between gap-4 pt-1">
              <div className="space-y-1">
                <span className="font-medium text-foreground block">Allow New User Registrations</span>
                <p className="text-[11px] text-muted-foreground">
                  If disabled, new user signups via `/api/auth/register` will be rejected.
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={allowRegistrations}
                  onChange={(e) => setAllowRegistrations(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-muted peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary" />
              </label>
            </div>
          </div>
        </div>

        {/* Save Bar */}
        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-muted-foreground font-mono">
            Last updated: {settings?.updated_at ? new Date(settings.updated_at).toLocaleString() : "Never"}
          </span>
          <Button type="submit" size="sm" disabled={saving} className="gap-1.5 text-xs">
            <Save className="size-3.5" />
            <span>{saving ? "Saving Changes..." : "Save Settings"}</span>
          </Button>
        </div>
      </form>

      {/* Extension OTA & Remote DOM Selectors */}
      <form onSubmit={handleSaveOta} className="rounded-xl border border-border bg-card p-6 shadow-2xs space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <Blocks className="size-4 text-violet-500" />
            <div>
              <h3 className="text-sm font-semibold text-foreground">Extension OTA & Remote Selectors</h3>
              <p className="text-[11px] text-muted-foreground">
                Push live version gates, deprecated model remaps, and CodeChef DOM selectors without republishing the extension.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Badge
              variant="outline"
              className={`font-mono text-[10px] ${
                otaEnabled
                  ? "text-emerald-500 border-emerald-500/20 bg-emerald-500/10"
                  : "text-amber-500 border-amber-500/20 bg-amber-500/10"
              }`}
            >
              {otaEnabled ? "OTA OVERRIDES ACTIVE" : "OTA OVERRIDES DISABLED"}
            </Badge>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={otaEnabled}
                onChange={(e) => setOtaEnabled(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-muted peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-violet-500" />
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="space-y-1.5">
            <label className="font-medium text-foreground">Latest Extension Version</label>
            <Input
              placeholder="1.0.0"
              value={otaLatestVer}
              onChange={(e) => setOtaLatestVer(e.target.value)}
              className="font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <label className="font-medium text-foreground">Minimum Supported Version</label>
            <Input
              placeholder="1.0.0"
              value={otaMinVer}
              onChange={(e) => setOtaMinVer(e.target.value)}
              className="font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <label className="font-medium text-foreground">Download / Update ZIP URL</label>
            <Input
              placeholder="https://your-app.vercel.app/downloads/fastac-extension.zip"
              value={otaDownloadUrl}
              onChange={(e) => setOtaDownloadUrl(e.target.value)}
              className="text-xs"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1.5">
            <label className="font-medium text-foreground">Extension Announcement Banner</label>
            <Input
              placeholder="Optional announcement displayed in extension"
              value={otaAnnouncement}
              onChange={(e) => setOtaAnnouncement(e.target.value)}
              className="text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <label className="font-medium text-foreground">Release Notes</label>
            <Input
              placeholder="Live AI model updates and DOM selector fixes"
              value={otaReleaseNotes}
              onChange={(e) => setOtaReleaseNotes(e.target.value)}
              className="text-xs"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1.5">
            <label className="font-medium text-foreground">Model Deprecation Remaps (JSON)</label>
            <textarea
              rows={9}
              value={otaRemapsText}
              onChange={(e) => setOtaRemapsText(e.target.value)}
              spellCheck={false}
              className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-[11px] leading-relaxed focus:outline-hidden focus:ring-1 focus:ring-primary"
            />
          </div>
          <div className="space-y-1.5">
            <label className="font-medium text-foreground">Remote DOM Selectors (JSON)</label>
            <textarea
              rows={9}
              value={otaSelectorsText}
              onChange={(e) => setOtaSelectorsText(e.target.value)}
              spellCheck={false}
              className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-[11px] leading-relaxed focus:outline-hidden focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>

        {otaJsonError && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive font-mono">
            {otaJsonError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-xs text-muted-foreground font-mono">
            OTA updated: {otaConfig?.updated_at ? new Date(otaConfig.updated_at).toLocaleString() : "Defaults"}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleResetOtaDefaults}
              disabled={!otaConfig}
              className="gap-1.5 text-xs"
            >
              <RotateCcw className="size-3.5" />
              <span>Reset Selectors to Defaults</span>
            </Button>
            <Button type="submit" size="sm" disabled={otaSaving} className="gap-1.5 text-xs">
              <Save className="size-3.5" />
              <span>{otaSaving ? "Publishing OTA..." : "Save OTA Config"}</span>
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}

