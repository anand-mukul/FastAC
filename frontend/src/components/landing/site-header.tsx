"use client";

import { useState } from "react";
import Link from "next/link";
import styles from "./studio.module.css";
import { Menu } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { NavigationDrawer } from "@/components/navigation-drawer";
import { useAuth } from "@/lib/auth-context";
import { buttonVariants } from "@/components/ui/button";

const sections = [
  ["/#architecture", "Features"],
  ["/#demo", "Demo"],
  ["/#workspace", "Examples"],
  ["/pricing", "Pricing"],
  ["/#faq", "FAQ"],
  ["/contact", "Contact"],
];

export function SiteHeader({ inverse = false }: { inverse?: boolean }) {
  const [open, setOpen] = useState(false);
  const { user, isLoading } = useAuth();

  return (
    <header
      data-inverse={inverse}
      className={styles.header + " sticky top-0 z-40 border-b bg-card"}
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 lg:gap-14 md:gap-6">
          <button
            type="button"
            aria-label="Open navigation menu"
            onClick={() => setOpen(true)}
            className="grid size-9 place-items-center lg:hidden"
          >
            <Menu size={19} />
          </button>
          <NavigationDrawer
            desktop={1024}
            open={open}
            close={() => setOpen(false)}
          >
            <nav aria-label="Mobile" className="grid gap-1 p-4 pt-16">
              {sections.map(([href, label]) => (
                <Link
                  key={href}
                  className="rounded-lg p-3 text-sm hover:bg-muted"
                  href={href}
                  onClick={() => setOpen(false)}
                >
                  {label}
                </Link>
              ))}
              {!user && (
                <Link href="/login" className="p-3 text-sm">
                  Sign in
                </Link>
              )}
            </nav>
          </NavigationDrawer>
          <Link
            href="/"
            className="flex items-center gap-2 text-xl font-semibold tracking-tight"
          >
            <span className="grid place-items-center text-primary">
              <BrandMark className="size-9" />
            </span>
            FastAC
          </Link>
          <nav
            aria-label="Main"
            className="hidden lg:flex items-center gap-5 lg:gap-8 text-sm text-muted-foreground"
          >
            {sections.map(([href, label]) => (
              <Link
                key={href}
                className="hover:text-primary transition-colors"
                href={href}
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-5 h-10">
          {isLoading ? null : user ? (
            <Link href="/dashboard" className={buttonVariants()}>
              Dashboard
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className="hidden sm:block text-sm font-medium hover:text-primary"
              >
                Sign in
              </Link>
              <Link href="/register" className={buttonVariants()}>
                Create account
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
