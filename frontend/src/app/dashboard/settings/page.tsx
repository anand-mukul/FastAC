"use client";

import * as React from "react";
import {
  User,
  Shield,
  Palette,
  Check,
  Copy,
  Loader2,
  ExternalLink,
  Laptop,
  Lock,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useAuth } from "@/lib/auth-context";
import { authApi, parseErrorMessage } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import Link from "next/link";

export default function CustomerSettingsPage() {
  const { user, refreshUser } = useAuth();
  const { theme, setTheme } = useTheme();

  const [draftDisplayName, setDraftDisplayName] = React.useState<string | null>(null);
  const displayName = draftDisplayName ?? user?.display_name ?? "";
  const setDisplayName = (val: string) => setDraftDisplayName(val);
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [copiedId, setCopiedId] = React.useState(false);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      toast.error("Display name cannot be empty.");
      return;
    }

    try {
      setSavingProfile(true);
      await authApi.updateProfile(displayName.trim());
      await refreshUser();
      toast.success("Profile updated successfully.");
    } catch (err) {
      toast.error(parseErrorMessage(err, "Failed to update profile."));
    } finally {
      setSavingProfile(false);
    }
  };

  const copyUserId = () => {
    if (!user?.id) return;
    navigator.clipboard.writeText(user.id);
    setCopiedId(true);
    toast.success("User ID copied to clipboard.");
    setTimeout(() => setCopiedId(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Profile and preferences
        </h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Update your display name and choose how FastAC looks.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column (Profile & Identity) */}
        <div className="lg:col-span-2 space-y-6">
          {/* Profile Details Card */}
          <Card className="border-border bg-card">
            <CardHeader className="pb-3 border-b border-border">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <User className="size-4 text-primary" />
                <span>Profile</span>
              </CardTitle>
              <CardDescription className="text-xs">
                Your public identity across FastAC and extension sessions.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4 space-y-4">
              <form onSubmit={handleUpdateProfile} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="display-name" className="text-sm font-medium text-foreground">
                    Display name
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <Input
                      id="display-name"
                      maxLength={100}
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. Alex Chen"
                      className="min-w-0 flex-1 basis-48 h-10 text-sm"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={savingProfile || displayName === user?.display_name}
                      className="h-9 px-4 text-sm font-medium bg-primary hover:bg-primary/90 text-primary-foreground"
                    >
                      {savingProfile ? (
                        <>
                          <Loader2 className="size-3.5 animate-spin mr-1.5" />
                          <span>Saving...</span>
                        </>
                      ) : (
                        <span>Save changes</span>
                      )}
                    </Button>
                  </div>
                </div>
              </form>

              <div className="pt-2 border-t border-border grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <span className="text-muted-foreground block text-xs mb-1 font-medium">
                    Primary email
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-foreground font-medium">
                      {user?.email || "—"}
                    </span>
                  </div>
                </div>

                <div>
                  <span className="text-muted-foreground block text-xs mb-1 font-medium">
                    Account role
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="capitalize">{user?.role?.toLowerCase().replaceAll("_", " ")}</span>
                  </div>
                </div>

                <div>
                  <span className="text-muted-foreground block text-xs mb-1 font-medium">
                    Sign-in method
                  </span>
                  <div className="flex items-center gap-1.5 font-mono text-foreground">
                    <Lock className="size-3 text-muted-foreground" />
                    <span>{user?.auth_provider?.toUpperCase() === "GOOGLE" ? "Google" : "Email and password"}</span>
                  </div>
                </div>

                <div>
                  <span className="text-muted-foreground block text-xs mb-1 font-medium">
                    Account ID
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm text-muted-foreground truncate max-w-[140px]">
                      {user?.id || "—"}
                    </span>
                    <button
                      type="button"
                      onClick={copyUserId}
                      className="text-muted-foreground hover:text-foreground transition p-0.5"
                      title="Copy Account ID"
                    >
                      {copiedId ? (
                        <Check className="size-3 text-success" />
                      ) : (
                        <Copy className="size-3" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Theme & Appearance Card */}
          <Card className="border-border bg-card">
            <CardHeader className="pb-3 border-b border-border">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Palette className="size-4 text-primary" />
                <span>Appearance</span>
              </CardTitle>
              <CardDescription className="text-xs">
                Choose a theme or follow your device setting.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4">
              <div className="grid grid-cols-3 gap-2 max-w-md">
                {["light","dark","system"].map(option =>
                  <button key={option} type="button" aria-pressed={theme===option}
                    className="flex min-h-11 items-center justify-center gap-1 rounded-lg border text-sm font-medium capitalize hover:bg-muted aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground"
                    onClick={() => setTheme(option)}>
                    {option}
                  </button>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Column (Privacy & Security Shortcuts) */}
        <div className="space-y-6">
          {/* Privacy & Zero-Retention Notice */}
          <Card className="border-border bg-card">
            <CardHeader className="pb-3 border-b border-border">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Shield className="size-4 text-success" />
                <span>Code privacy</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4 text-xs space-y-3 text-muted-foreground">
              <p className="text-sm leading-relaxed">Read the <Link href="/privacy" className="text-primary underline">privacy policy</Link> for details about how FastAC processes code and account information.</p>
            </CardContent>
          </Card>

          {/* Quick Links Card */}
          <Card className="border-border bg-card">
            <CardHeader className="pb-3 border-b border-border">
              <CardTitle className="text-sm font-semibold">
                Account security
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4 space-y-2">
              <Link
                href="/dashboard/security"
                className="flex items-center justify-between p-2.5 rounded-lg border border-border/60 hover:bg-muted/50 transition text-xs group"
              >
                <div className="flex items-center gap-2.5">
                  <Lock className="size-3.5 text-primary" />
                  <span className="font-medium text-foreground">Password and sessions</span>
                </div>
                <ExternalLink className="size-3 text-muted-foreground group-hover:text-foreground transition" />
              </Link>

              <Link
                href="/dashboard/devices"
                className="flex items-center justify-between p-2.5 rounded-lg border border-border/60 hover:bg-muted/50 transition text-xs group"
              >
                <div className="flex items-center gap-2.5">
                  <Laptop className="size-3.5 text-primary" />
                  <span className="font-medium text-foreground">Connected devices</span>
                </div>
                <ExternalLink className="size-3 text-muted-foreground group-hover:text-foreground transition" />
              </Link>

              <div className="pt-3 border-t border-border">
                <span className="text-sm text-muted-foreground block mb-1">
                  Need to close your account?
                </span>
                <Link
                  href="/dashboard/support"
                  className="text-xs text-destructive hover:text-destructive transition font-medium"
                >
                  Contact support for account deletion →
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

