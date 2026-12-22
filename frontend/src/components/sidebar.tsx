"use client";

import { useLayoutEffect, useRef, useSyncExternalStore, type ReactElement, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const fallback = new Map<string, boolean>();

function subscribe(update: () => void) {
  window.addEventListener("fastac-sidebar-pref", update);
  window.addEventListener("storage", update);
  return () => {
    window.removeEventListener("fastac-sidebar-pref", update);
    window.removeEventListener("storage", update);
  };
}

function read(key: string) {
  if (fallback.has(key)) return fallback.get(key)!;
  try {
    return localStorage.getItem(key) === "true";
  } catch {
    return false;
  }
}

export function useSidebarPreference(panel: "admin" | "customer") {
  const key = "fastac_" + panel + "_sidebar_collapsed";
  const collapsed = useSyncExternalStore(subscribe, () => read(key), () => false);
  function toggle() {
    const next = !read(key);
    try {
      localStorage.setItem(key, String(next));
      fallback.delete(key);
    } catch {
      // Keep the control usable when browser storage is blocked.
      fallback.set(key, next);
    }
    window.dispatchEvent(new Event("fastac-sidebar-pref"));
  }
  return { collapsed, toggle };
}

export function SidebarHint({ label, children }: { label?: string; children: ReactElement }) {
  if (!label) return children;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent role="tooltip" side="right" sideOffset={16}>{label}</TooltipContent>
    </Tooltip>
  );
}

export function SidebarToggle({ collapsed, toggle }: { collapsed: boolean; toggle: () => void }) {
  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <SidebarHint label={label}>
      <button type="button" onClick={toggle} aria-label={label} aria-expanded={!collapsed}
        className="hidden size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 lg:flex">
        <Icon aria-hidden size={18} />
      </button>
    </SidebarHint>
  );
}

// Only scroll the links, never the page behind a drawer or the dashboard itself.
export function SidebarScroll({ collapsed, children, className = "" }: {
  collapsed: boolean; children: ReactNode; className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const path = usePathname();
  useLayoutEffect(() => {
    const menu = ref.current;
    const current = menu?.querySelector('[aria-current="page"]');
    if (!menu || !current) return;
    const reveal = () => {
      const box = menu.getBoundingClientRect();
      const link = current.getBoundingClientRect();
      if (link.top < box.top) menu.scrollTop += link.top - box.top - 8;
      else if (link.bottom > box.bottom) menu.scrollTop += link.bottom - box.bottom + 8;
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(menu);
    return () => observer.disconnect();
  }, [path, collapsed]);
  return <div ref={ref} className={"min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin] " + className}>{children}</div>;
}
