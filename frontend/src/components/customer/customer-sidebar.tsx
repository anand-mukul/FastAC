"use client";
import { NavigationDrawer } from "@/components/navigation-drawer";

import { staffHome } from "@/lib/permissions";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  CreditCard,
  Activity,
  Receipt,
  Laptop,
  LifeBuoy,
  Settings,
  Shield,
  LogOut,
  ShieldAlert,
  ChevronRight,
  Download,
} from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { ChromeIcon } from "@/components/ui/icons";
import { useAuth } from "@/lib/auth-context";
import { Button } from "@/components/ui/button";
import { ExtensionModal } from "@/components/extension-modal";

interface NavItem {
  title: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: string;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const CUSTOMER_NAV_SECTIONS: NavSection[] = [
  {
    title: "Overview",
    items: [
      { title: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
    ],
  },
  {
    title: "Plan and billing",
    items: [
      { title: "Plan and limits", href: "/dashboard/subscription", icon: CreditCard },
      { title: "Usage", href: "/dashboard/usage", icon: Activity },
      { title: "Payment history", href: "/dashboard/billing", icon: Receipt },
    ],
  },
  {
    title: "Tools",
    items: [
      { title: "Devices", href: "/dashboard/devices", icon: Laptop },
      { title: "Support", href: "/dashboard/support", icon: LifeBuoy },
    ],
  },
  {
    title: "Settings",
    items: [
      { title: "Profile and preferences", href: "/dashboard/settings", icon: Settings },
      { title: "Security and sessions", href: "/dashboard/security", icon: Shield },
    ],
  },
];

interface CustomerSidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
}

export function CustomerSidebar({ isOpen, onClose }: CustomerSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();

  const handleLogout = async () => {
    await logout();
    router.push("/login");
  };

  const initial = (user?.display_name || user?.email || "U").charAt(0).toUpperCase();

  const content = (
    <div className="flex h-full flex-col bg-card">
        {/* Brand Header */}
        <div className="flex h-14 items-center justify-between px-4 border-b border-border">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs group-hover:scale-105 transition">
              <BrandMark className="size-5" />
            </div>
            <div className="flex flex-col">
              <span className="font-bold text-base tracking-tight text-foreground">FastAC</span>
              <span className="text-xs text-muted-foreground">Workspace</span>
            </div>
          </Link>
        </div>

        {/* Navigation Sections */}
        <div className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {CUSTOMER_NAV_SECTIONS.map((section) => (
            <div key={section.title} className="space-y-1">
              <span className="px-2 text-xs text-muted-foreground font-semibold">
                {section.title}
              </span>
              <div className="space-y-0.5 pt-1">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      aria-current={isActive ? "page" : undefined}
                      onClick={onClose}
                      className={`flex items-center justify-between rounded-lg px-2.5 py-2.5 text-sm font-medium transition-colors ${
                        isActive
                          ? "bg-primary text-primary-foreground "
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Icon className="size-4 shrink-0" />
                        <span>{item.title}</span>
                      </div>
                      {item.badge && (
                        <span className="rounded bg-primary/20 px-1.5 py-0.2 text-xs font-mono">
                          {item.badge}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}

          {/* Quick Extension Download Box */}
          <div className="p-3 rounded-xl bg-muted/40 border border-border/80 space-y-2 mt-2">
            <div className="flex items-center gap-2 text-base font-semibold text-foreground">
              <ChromeIcon className="size-3.5 text-warning" />
              <span>Chrome extension</span>
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Use FastAC in CodeChef and Cloud Labs.
            </p>
            <ExtensionModal>
              <button className="w-full py-1.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer shadow-xs">
                <Download className="size-3" />
                <span>Install extension</span>
              </button>
            </ExtensionModal>
          </div>

          {/* Staff workspace */}
          {staffHome(user?.role) && (
            <div className="pt-2 border-t border-border/80">

              <div className="pt-1">
                <Link
                  href={staffHome(user?.role) ?? "/dashboard"}
                  className="flex items-center justify-between rounded-lg border border-amber-500/20 bg-amber-500/5 px-2.5 py-1.5 text-sm font-medium text-warning hover:bg-amber-500/10 transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="size-4 shrink-0" />
                    <span>Staff workspace</span>
                  </div>
                  <ChevronRight className="size-3.5" />
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Legal Links & User Account Footer */}
        <div className="p-3 border-t border-border bg-card/60 space-y-2">
          <div className="flex items-center justify-between text-sm text-muted-foreground px-1 font-mono">
            <Link href="/privacy" className="hover:text-foreground transition">Privacy</Link>
            <span>•</span>
            <Link href="/terms" className="hover:text-foreground transition">Terms</Link>
            <span>•</span>
            <Link href="/refund" className="hover:text-foreground transition">Refunds</Link>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-border/70 bg-background/50 p-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/10 text-sm font-semibold text-primary">
                {initial}
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-semibold text-foreground truncate text-xs">
                  {user?.display_name || "Developer"}
                </span>
                <span className="text-sm text-muted-foreground font-mono truncate">
                  {user?.email}
                </span>
              </div>
            </div>

            <Button
              variant="ghost"
              size="icon"
              onClick={handleLogout}
              className="size-7 text-muted-foreground hover:text-destructive hover:bg-rose-500/10 shrink-0 cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="size-3.5" />
              <span className="sr-only">Logout</span>
            </Button>
          </div>
        </div>
    </div>
  );

  return (
    <>
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 border-r md:block">{content}</aside>
      <NavigationDrawer open={isOpen} close={onClose}>{content}</NavigationDrawer>
    </>
  );
}
