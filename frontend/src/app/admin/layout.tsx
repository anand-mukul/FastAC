"use client";
import { canAccess } from "@/lib/permissions";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { AdminHeader } from "@/components/admin/admin-header";
import { AdminCommandMenu } from "@/components/admin/admin-command-menu";
import { useAuth } from "@/lib/auth-context";
import { ShieldAlert, ArrowLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { user, token, isLoading, verificationRequired } = useAuth();
  const path = usePathname();
  const isCollapsed = React.useSyncExternalStore(
    (cb) => {
      window.addEventListener("fastac-sidebar-pref", cb);
      window.addEventListener("storage", cb);
      return () => {
        window.removeEventListener("fastac-sidebar-pref", cb);
        window.removeEventListener("storage", cb);
      };
    },
    () => typeof window !== "undefined" && localStorage.getItem("fastac_admin_sidebar_collapsed") === "true",
    () => false
  );
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [commandOpen, setCommandOpen] = React.useState(false);

  const handleToggleCollapse = () => {
    if (typeof window !== "undefined") {
      localStorage.setItem("fastac_admin_sidebar_collapsed", String(!isCollapsed));
      window.dispatchEvent(new Event("fastac-sidebar-pref"));
    }
  };

  React.useEffect(() => {
    if (!isLoading && !token) {
      router.replace((verificationRequired ? "/verify-email?returnUrl=" : "/login?returnUrl=") + encodeURIComponent(path));
    }
  }, [isLoading, token, router, path, verificationRequired]);

  // Auth & RBAC Check
  if (isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-background text-muted-foreground">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="size-6 animate-spin text-primary" />
          <p className="text-sm">Checking access…</p>
        </div>
      </div>
    );
  }

  if (!token) {
    return null;
  }

  if (!canAccess(user?.role, path)) {
    return (
      <div className="workspace flex min-h-screen w-full items-center justify-center bg-background p-4">
        <div className="max-w-md w-full rounded-lg border bg-card p-6 text-center space-y-4">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive mx-auto">
            <ShieldAlert className="size-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-foreground">Access restricted</h2>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Your account (<span className="font-mono text-foreground">{user?.email}</span>) does not have access to this page.
            </p>
          </div>
          <div className="pt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => router.push("/dashboard")}
              className="gap-2 text-xs"
            >
              <ArrowLeft className="size-3.5" /> Return to dashboard
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="workspace flex min-h-screen w-full bg-background text-foreground antialiased selection:bg-primary/20 selection:text-primary">
      <a className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-card focus:p-3" href="#main">Skip to content</a>
      {/* Persistent Left Sidebar */}
      <AdminSidebar
        isCollapsed={isCollapsed}
        onToggleCollapse={handleToggleCollapse}
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
      />

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0">
        <AdminHeader
          onMobileOpen={() => setMobileOpen(true)}
          onOpenCommand={() => setCommandOpen(true)}
        />

        <main key={user?.id} id="main" className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Global Command Palette */}
      <AdminCommandMenu
        open={commandOpen}
        onOpenChange={setCommandOpen}
      />
    </div>
  );
}

