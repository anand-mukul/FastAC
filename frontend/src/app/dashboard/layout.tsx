"use client";

import "./workspace.css";
import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { CustomerSidebar } from "@/components/customer/customer-sidebar";
import { CustomerHeader } from "@/components/customer/customer-header";

export default function CustomerDashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const path = usePathname();
  const { user, token, isLoading, verificationRequired } = useAuth();
  const [sidebarOpen, setSidebarOpen] = React.useState(false);

  React.useEffect(() => {
    if (isLoading) return;
    const params = new URLSearchParams(location.search);
    if (params.get("error") === "invalid_token") {
      router.replace("/verify-email?error=invalid_token");
    } else if (!token) {
      router.replace((verificationRequired ? "/verify-email?returnUrl=" : "/login?returnUrl=") + encodeURIComponent(path) +
        (params.get("verified") === "true" ? "&verified=true" : ""));
    } else if (params.has("verified")) {
      params.delete("verified");
      history.replaceState(history.state, "", path + (params.size ? "?" + params : ""));
    }
  }, [isLoading, token, router, path, verificationRequired]);

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="size-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <span className="text-sm text-muted-foreground">Checking your session…</span>
        </div>
      </div>
    );
  }

  if (!token) {
    return null;
  }

  return (
    <div className="workspace customer-space flex min-h-screen bg-background text-foreground">
      <a className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-card focus:p-3" href="#main">Skip to content</a>
      <CustomerSidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="flex flex-1 flex-col min-w-0">
        <CustomerHeader
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
        />
        <main key={user?.id} id="main" className="flex-1 px-4 py-7 sm:px-6 lg:p-10 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}

