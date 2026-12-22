"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, Ticket, ChartNoAxesColumn, Receipt, Laptop,
  LifeBuoy, UserRound, ShieldCheck, LogOut, ShieldAlert,
} from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { SidebarHint, SidebarScroll, SidebarToggle, useSidebarPreference } from "@/components/sidebar";
import { NavigationDrawer } from "@/components/navigation-drawer";
import { useAuth } from "@/lib/auth-context";
import { staffHome } from "@/lib/permissions";

const groups = [
  {name: "Workspace", items: [
    ["Overview", "/dashboard", LayoutDashboard],
    ["Usage", "/dashboard/usage", ChartNoAxesColumn],
    ["Plans", "/dashboard/subscription", Ticket],
    ["Billing", "/dashboard/billing", Receipt],
  ]},
  {name: "Account", items: [
    ["Devices", "/dashboard/devices", Laptop],
    ["Security", "/dashboard/security", ShieldCheck],
    ["Profile", "/dashboard/settings", UserRound],
    ["Support", "/dashboard/support", LifeBuoy],
  ]},
] as const;

export function CustomerSidebar({isOpen, onClose}: {isOpen?: boolean; onClose?: () => void}) {
  const path = usePathname();
  const { user, logout } = useAuth();
  const { collapsed, toggle } = useSidebarPreference("customer");
  const compact = collapsed && !isOpen;
  const admin = staffHome(user?.role);
  const name = user?.display_name || user?.email || "Account";

  const content = <div className="customer-rail" data-compact={compact}>
    <div className={compact ? "flex h-16 shrink-0 items-center justify-center" : "flex shrink-0 items-center justify-between pr-3"}>
      {!compact && <Link href="/" className="customer-logo" onClick={onClose}>
        <BrandMark className="size-9 text-primary"/> FastAC
      </Link>}
      <SidebarToggle collapsed={compact} toggle={toggle} />
    </div>
    <SidebarScroll collapsed={compact}>
      <nav aria-label="Account navigation">
        {groups.map(group => <div key={group.name}>
          {!compact && <p>{group.name}</p>}
          {group.items.map(([title, href, Icon]) => {
            const active = path === href || (href !== "/dashboard" && path.startsWith(href + "/"));
            return <SidebarHint key={href} label={compact ? title : undefined}>
              <Link href={href} aria-label={title} onClick={onClose} aria-current={active ? "page" : undefined}>
                <Icon size={18} /> {!compact && title}
              </Link>
            </SidebarHint>;
          })}
        </div>)}
        {admin && <SidebarHint label={compact ? "Admin panel" : undefined}>
          <Link href={admin} aria-label="Admin panel" onClick={onClose}><ShieldAlert size={18}/>{!compact && "Admin panel"}</Link>
        </SidebarHint>}
      </nav>
    </SidebarScroll>
    <div className="customer-id">
      <SidebarHint label={compact ? name : undefined}>
        <Link href="/dashboard/settings" onClick={onClose} aria-label={compact ? "Profile for " + name : undefined}>
          <span>{name.charAt(0).toUpperCase()}</span>
          {!compact && <div className="min-w-0">
            <p className="truncate font-medium">{name}</p>
            <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
          </div>}
        </Link>
      </SidebarHint>
      <SidebarHint label="Sign out">
        <button className="grid size-10 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-muted hover:text-destructive" aria-label="Sign out" onClick={()=>void logout().catch(()=>{/* AuthProvider shows the error. */})}>
          <LogOut size={17}/>
        </button>
      </SidebarHint>
    </div>
  </div>;

  return <>
    <aside className={"sticky top-0 hidden h-dvh shrink-0 border-r lg:block " + (compact ? "w-16" : "w-56 xl:w-64")}>{content}</aside>
    <NavigationDrawer desktop={1024} open={isOpen} close={onClose}>{content}</NavigationDrawer>
  </>;
}
