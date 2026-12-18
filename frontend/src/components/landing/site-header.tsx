"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ExtensionModal } from "@/components/extension-modal";
import { useAuth } from "@/lib/auth-context";

export function SiteHeader() {
  const { user } = useAuth();

  return (
    <header className="sticky top-0 z-50 h-14 border-b border-zinc-800/80 bg-[#09090b]/85 backdrop-blur-md">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-4">
        <div className="flex items-center gap-7">
          <Link href="/" className="flex items-center gap-2.5 group">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-zinc-800 bg-zinc-900 group-hover:border-zinc-700 transition-colors">
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
                className="text-zinc-100"
              >
                <path
                  d="M5.25 4.5L2 8l3.25 3.5M10.75 4.5L14 8l-3.25 3.5M8.9 3.5l-1.8 9"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="font-semibold tracking-tight text-sm text-zinc-100">
              FastAC
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-[13px] text-zinc-400">
            <a href="#workspace" className="hover:text-zinc-100 transition-colors">
              Workspace
            </a>
            <a href="#architecture" className="hover:text-zinc-100 transition-colors">
              Architecture
            </a>
            <a href="#passes" className="hover:text-zinc-100 transition-colors">
              Pricing
            </a>
            <a href="#faq" className="hover:text-zinc-100 transition-colors">
              Questions
            </a>
            <Link href="/contact" className="hover:text-zinc-100 transition-colors">
              Contact
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          {user ? (
            <Link
              href="/dashboard"
              className="h-8 px-3.5 rounded-md bg-zinc-50 hover:bg-white text-zinc-950 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              Dashboard
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          ) : (
            <>
              <Link
                href="/login"
                className="text-xs text-zinc-400 hover:text-zinc-100 px-2.5 py-1.5 transition-colors"
              >
                Sign in
              </Link>
              <ExtensionModal triggerClassName="h-8 px-3.5 rounded-md bg-zinc-50 hover:bg-white text-zinc-950 text-xs font-medium transition-colors cursor-pointer" />
            </>
          )}
        </div>
      </div>
    </header>
  );
}
