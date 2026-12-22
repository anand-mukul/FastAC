"use client";
import { SidebarHint, SidebarScroll, SidebarToggle } from "@/components/sidebar";
import { NavigationDrawer } from "@/components/navigation-drawer";

import { staffHome, canAccess } from "@/lib/permissions";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  CreditCard,
  Layers,
  Tag,
  IndianRupee,
  RotateCcw,
  TrendingUp,
  Cpu,
  Sliders,
  BarChart3,
  Flag,
  LifeBuoy,
  Clock,
  Activity,
  ScrollText,
  Settings,
  PanelsTopLeft,
  LogOut,
} from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth-context";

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

const NAV_SECTIONS: NavSection[] = [
  {
    title: "Workspace",
    items: [
      { title: "Overview", href: "/admin", icon: LayoutDashboard },
    ],
  },
  {
    title: "Customers",
    items: [
      { title: "Users", href: "/admin/users", icon: Users },
      { title: "Subscriptions", href: "/admin/subscriptions", icon: CreditCard },
      { title: "Plans", href: "/admin/plans", icon: Layers },
      { title: "Coupons", href: "/admin/coupons", icon: Tag },
    ],
  },
  {
    title: "Billing",
    items: [
      { title: "Payments", href: "/admin/payments", icon: IndianRupee },
      { title: "Refunds", href: "/admin/refunds", icon: RotateCcw },
      { title: "Revenue", href: "/admin/revenue", icon: TrendingUp },
    ],
  },
  {
    title: "Platform",
    items: [
      { title: "AI Analytics", href: "/admin/ai-analytics", icon: Cpu },
      { title: "AI Providers", href: "/admin/ai-providers", icon: Sliders },

      { title: "Product Analytics", href: "/admin/product-analytics", icon: BarChart3 },
      { title: "Feature Flags", href: "/admin/feature-flags", icon: Flag },
    ],
  },
  {
    title: "Operations",
    items: [
      { title: "Support", href: "/admin/support", icon: LifeBuoy },
      { title: "Background Jobs", href: "/admin/jobs", icon: Clock },
      { title: "System Health", href: "/admin/system-health", icon: Activity },
      { title: "Audit Logs", href: "/admin/audit-logs", icon: ScrollText },

      { title: "Settings", href: "/admin/settings", icon: Settings },
    ],
  },
];

interface AdminSidebarProps {
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}

export function AdminSidebar({
  isCollapsed: compact,
  onToggleCollapse,
  mobileOpen = false,
  onMobileClose,
}: AdminSidebarProps) {
  const isCollapsed = compact && !mobileOpen;
  const pathname = usePathname();
  const { user, logout } = useAuth();

  const isLinkActive = (href: string) => {
    if (href === "/admin") {
      return pathname === "/admin";
    }
    return pathname.startsWith(href);
  };

  const sidebarContent = (
    <div data-compact={isCollapsed} className="admin-rail flex h-full flex-col justify-between overflow-hidden">
      {/* Header / Brand */}
      <div className="flex h-16 shrink-0 items-center justify-between px-3.5 border-b border-border/80">
        <Link
          onClick={onMobileClose} aria-label="FastAC admin" href={staffHome(user?.role) ?? "/dashboard"}
          className="flex items-center gap-2.5 overflow-hidden transition-opacity hover:opacity-90"
        >
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground font-semibold shadow-xs">
            <BrandMark className="size-4" />
          </div>
          {!isCollapsed && (
            <div className="flex flex-col leading-none">
              <span className="text-sm font-semibold tracking-tight text-foreground">FastAC</span>
              <span className="text-xs text-muted-foreground mt-0.5">Workspace</span>
            </div>
          )}
        </Link>
        <SidebarToggle collapsed={isCollapsed} toggle={onToggleCollapse} />
      </div>

      {/* Navigation Sections */}
      <SidebarScroll collapsed={isCollapsed} className={isCollapsed ? "px-1 py-2 space-y-1" : "px-3 py-4 space-y-4"}>
        {NAV_SECTIONS.map(section => ({ ...section, items: section.items.filter(item => canAccess(user?.role, item.href)) })).filter(section => section.items.length > 0).map((section) => (
          <div key={section.title} className="space-y-1">
            {!isCollapsed && section.title !== "Workspace" && (
              <h4 className="px-2.5 text-sm font-semibold text-muted-foreground/70">
                {section.title}
              </h4>
            )}
            <nav className="space-y-0.5">
              {section.items.map((item) => {
                const active = isLinkActive(item.href);
                const Icon = item.icon;

                return (
                  <SidebarHint key={item.href} label={isCollapsed ? item.title : undefined}>
                    <Link
                      href={item.href} aria-label={item.title} aria-current={active ? "page" : undefined}
                      onClick={onMobileClose}
                      className={cn(
                        "flex items-center rounded-lg font-medium transition-colors",
                        isCollapsed ? "mx-auto h-8 w-10 justify-center" : "gap-2.5 px-2.5 py-2 text-[13px]",
                        active
                          ? "bg-primary text-primary-foreground shadow-xs font-semibold"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      {!isCollapsed && <span className="truncate">{item.title}</span>}
                      {!isCollapsed && item.badge && (
                        <span className="ml-auto rounded-md bg-primary/20 px-1.5 py-0.5 text-sm font-semibold text-primary">
                          {item.badge}
                        </span>
                      )}
                    </Link>
                  </SidebarHint>
                );
              })}
            </nav>
          </div>
        ))}
      </SidebarScroll>

      {/* Footer / Account */}
      <div className="shrink-0 border-t border-border p-2 space-y-1">
        <SidebarHint label={isCollapsed ? "Customer portal" : undefined}>
          <Link onClick={onMobileClose}
            aria-label="Customer portal" href="/dashboard"
            className={cn(
              "flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground transition-colors",
              isCollapsed && "justify-center px-0"
            )}
          >
            <PanelsTopLeft className="size-3.5 shrink-0" />
            {!isCollapsed && <span>Customer Portal</span>}
          </Link>
        </SidebarHint>
        <div
          className={cn(
            "flex items-center justify-between rounded-xl p-2 bg-muted/40",
            isCollapsed && "flex-col p-1.5 gap-2"
          )}
        >
          {!isCollapsed && (
            <div className="flex flex-col min-w-0 pr-2">
              <span className="text-sm font-medium text-foreground truncate">
                {user?.display_name || user?.email?.split("@")[0] || "Administrator"}
              </span>
              <span className="text-sm text-muted-foreground truncate">{user?.email}</span>
            </div>
          )}
          <SidebarHint label="Log out">
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => void logout().catch(() => {/* AuthProvider reports the error. */})}
                className="text-muted-foreground hover:text-destructive shrink-0"
                aria-label="Log out"
              >
                <LogOut className="size-3.5" />
              </Button>
          </SidebarHint>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh lg:block shrink-0 z-30",
          isCollapsed ? "w-16" : "w-56"
        )}
      >
        {sidebarContent}
      </aside>

      <NavigationDrawer open={mobileOpen} close={onMobileClose} desktop={1024}>
        {sidebarContent}
      </NavigationDrawer>
    </>
  );
}

