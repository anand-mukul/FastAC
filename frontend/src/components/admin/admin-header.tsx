"use client";
import { staffHome } from "@/lib/permissions";
import { useAuth } from "@/lib/auth-context";


import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Menu,
  Search,
  Sun,
  Moon,
  Laptop,
  Shield,
  ChevronRight,
  LayoutDashboard,
} from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface AdminHeaderProps {
  onMobileOpen: () => void;
  onOpenCommand: () => void;
}

export function AdminHeader({
  onMobileOpen,
  onOpenCommand,
}: AdminHeaderProps) {
  const role = useAuth().user?.role;
  const pathname = usePathname();
  const { setTheme } = useTheme();

  // Generate readable breadcrumbs from path
  const segments = pathname.split("/").filter(Boolean);
  const breadcrumbItems = segments.map((seg, idx) => {
    const href = "/" + segments.slice(0, idx + 1).join("/");
    const label = idx > 1 ? "Profile" : seg.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    return { href, label, isLast: idx === segments.length - 1 };
  });

  return (
    <header className="admin-bar sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between border-b border-border bg-card px-4 lg:px-6">
      {/* Left: Mobile hamburger & Breadcrumbs */}
      <div className="flex items-center gap-3 min-w-0">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onMobileOpen}
          className="lg:hidden text-muted-foreground"
          aria-label="Open navigation menu"
        >
          <Menu className="size-4" />
        </Button>

        <span className="md:hidden font-semibold">FastAC</span>
        <nav className="hidden md:flex items-center gap-1.5 text-sm text-muted-foreground">
          <Link href="/" className="hover:text-foreground transition-colors">
            Home
          </Link>
          <ChevronRight className="size-3 text-muted-foreground/40" />
          {breadcrumbItems.map((item, idx) => (
            <React.Fragment key={item.href}>
              {idx > 0 && <ChevronRight className="size-3 text-muted-foreground/40" />}
              {item.isLast ? (
                <span className="font-semibold text-foreground tracking-tight">
                  {item.label}
                </span>
              ) : (
                <Link
                  href={item.href === "/admin" ? staffHome(role) || "/dashboard" : item.href}
                  className="hover:text-foreground transition-colors"
                >
                  {item.label}
                </Link>
              )}
            </React.Fragment>
          ))}
        </nav>
      </div>

      {/* Right: Global Search / Command trigger & Controls */}
      <div className="flex items-center gap-2">
        {/* Switcher to Customer Portal */}
        <Link
          href="/dashboard"
          className="hidden xl:inline-flex items-center gap-1.5 rounded-lg border border-border/80 bg-muted/40 px-2.5 py-1 text-sm font-medium text-foreground hover:bg-muted transition-colors"
        >
          <LayoutDashboard className="size-3 text-primary" />
          <span>User Portal</span>
        </Link>

        {/* Command Menu Button */}
        <Button
          variant="outline"
          size="sm"
          onClick={onOpenCommand}
          className="h-8 gap-2 px-2.5 sm:w-52 justify-between text-sm text-muted-foreground bg-muted/30 hover:bg-muted/60"
        >
          <div className="flex items-center gap-2">
            <Search className="size-3.5 text-muted-foreground/70" />
            <span className="hidden sm:inline">Find a page</span>
            <span className="sm:hidden">Search</span>
          </div>
          <kbd className="pointer-events-none hidden sm:inline-flex h-5 select-none items-center gap-1 rounded border border-border bg-background px-1.5 font-mono text-[10px] font-medium text-muted-foreground opacity-100">
            <span className="text-xs">Ctrl / ⌘</span>K
          </kbd>
        </Button>

        {/* Theme Mode Toggle */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground hover:text-foreground cursor-pointer"
              aria-label="Toggle theme"
            >
              <Sun className="size-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
              <Moon className="absolute size-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-32">
            <DropdownMenuItem onClick={() => setTheme("light")} className="text-xs cursor-pointer">
              <Sun className="mr-2 size-3.5 text-warning" /> Light
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setTheme("dark")} className="text-xs cursor-pointer">
              <Moon className="mr-2 size-3.5 text-primary" /> Dark
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setTheme("system")} className="text-xs cursor-pointer">
              <Laptop className="mr-2 size-3.5" /> System
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Global Security Role Badge */}
        <div className="hidden md:flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-sm font-medium text-success font-mono">
          <Shield className="size-3" />
          <span>{role?.toLowerCase().replaceAll("_", " ")}</span>
        </div>
      </div>
    </header>
  );
}
