"use client";

import { useState } from "react";
import Link from "next/link";
import styles from "./studio.module.css";
import { Menu } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { NavigationDrawer } from "@/components/navigation-drawer";
import { useAuth } from "@/lib/auth-context";
import { buttonVariants } from "@/components/ui/button";

export function SiteHeader({ landing = false }: { landing?: boolean }) {
  const sections = [
    ["/#demo", "How it works"],
    ["/#workspace", "Examples"],
    [landing ? "#passes" : "/pricing", "Pricing"],
  ];
  const [open, setOpen] = useState(false);
  const { user, isLoading } = useAuth();

  return (
    <header
      className={styles.header + " sticky top-0 z-40 border-b bg-card"}
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 lg:gap-14 md:gap-6">
          <button
            type="button"
            aria-label="Open navigation menu"
            aria-expanded={open}
            aria-haspopup="dialog"
            onClick={() => setOpen(true)}
            className="grid size-11 place-items-center md:hidden"
          >
            <Menu size={19} />
          </button>
          <NavigationDrawer
            desktop={768}
            open={open}
            close={() => setOpen(false)}
          >
            <nav aria-label="Mobile" className="grid gap-1 p-5 pt-14">
              {sections.map(([href, label]) => (
                <Link
                  key={href}
                  className="rounded-xl px-3 py-3 text-xl font-medium tracking-tight hover:bg-accent"
                  href={href}
                  onClick={() => setOpen(false)}
                >
                  {label}
                </Link>
              ))}
              {!user && !isLoading && (
                <Link prefetch={false} href="/login" onClick={() => setOpen(false)} className="mt-3 border-t p-3 text-base">
                  Sign in
                </Link>
              )}
            </nav>
          </NavigationDrawer>
          <Link
            href="/"
            className="flex whitespace-nowrap items-center gap-2 text-xl font-semibold tracking-tight"
          >
            <span className="grid place-items-center text-primary">
              <BrandMark className="size-9" />
            </span>
            FastAC
          </Link>
          <nav
            aria-label="Main"
            className="hidden md:flex items-center gap-5 lg:gap-8 text-sm text-muted-foreground"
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
            <Link href="/dashboard" className={buttonVariants({ className: styles.account })}>
              Dashboard
            </Link>
          ) : (
            <>
              <Link
                href="/login" prefetch={false}
                className="hidden sm:block text-sm font-medium hover:text-primary"
              >
                Sign in
              </Link>
              <Link prefetch={false} href="/register" className={buttonVariants({ className: styles.account })}>
                Create account
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
