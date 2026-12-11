import React from "react";
import Link from "next/link";
import { Sparkles, ArrowLeft, ShieldCheck, Lock, Eye, ChevronRight } from "lucide-react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy — FastAC",
  description:
    "Official FastAC Privacy Policy. Learn how we handle your browser extension telemetry, zero code storage guarantee, and payment security.",
};

const sections = [
  { id: "sec-1", title: "01. Introduction & Scope" },
  { id: "sec-2", title: "02. Information We Collect" },
  { id: "sec-3", title: "03. Extension Permissions & Safety" },
  { id: "sec-4", title: "04. Bring Your Own Key (BYOK)" },
  { id: "sec-5", title: "05. Data Retention & Deletion" },
  { id: "sec-6", title: "06. Security & Encryption" },
  { id: "sec-7", title: "07. Compliance & Contact" },
];

export default function PrivacyPolicyPage() {
  const lastUpdated = "November 10, 2026";

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col font-sans selection:bg-indigo-500/30 selection:text-indigo-200">
      {/* Header */}
      <header className="h-16 border-b border-white/[0.08] px-6 lg:px-12 flex items-center justify-between sticky top-0 bg-zinc-950/85 backdrop-blur-md z-30">
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-indigo-600 via-indigo-500 to-purple-500 flex items-center justify-center text-white shadow-md shadow-indigo-500/20 group-hover:scale-105 transition">
            <Sparkles className="w-4 h-4" />
          </div>
          <span className="font-semibold text-sm tracking-tight text-white">FastAC</span>
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 text-zinc-400 border border-zinc-800">
            PRIVACY
          </span>
        </Link>

        <div className="flex items-center gap-4">
          <Link
            href="/terms"
            className="text-xs text-zinc-400 hover:text-white transition hidden sm:inline"
          >
            Terms of Service
          </Link>
          <Link
            href="/refund"
            className="text-xs text-zinc-400 hover:text-white transition hidden sm:inline"
          >
            Refund Policy
          </Link>
          <Link
            href="/"
            className="px-3.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-medium flex items-center gap-1.5 border border-white/[0.08] transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Home</span>
          </Link>
        </div>
      </header>

      {/* Main Content Layout */}
      <main className="flex-1 py-14 px-6 lg:px-12 max-w-6xl mx-auto w-full">
        {/* Title Block */}
        <div className="space-y-3 pb-8 border-b border-white/[0.08] max-w-4xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded bg-zinc-900 border border-zinc-800 text-indigo-400 text-xs font-mono">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Developer Privacy Guarantee</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            FastAC Privacy Policy
          </h1>
          <p className="text-xs text-zinc-400 font-mono">
            Last Updated: {lastUpdated} • Applicable to Web Portal &amp; Chromium Extension
          </p>
        </div>

        {/* 3 Summary Badges */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 my-8 max-w-4xl">
          <div className="p-4 rounded-xl bg-zinc-900/40 border border-white/[0.08] space-y-1.5">
            <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
              <Lock className="w-4 h-4" />
              <span>Zero Code Storage</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              We never store complete source code, proprietary algorithms, or user editor buffers on persistent disk.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-zinc-900/40 border border-white/[0.08] space-y-1.5">
            <div className="flex items-center gap-2 text-indigo-400 text-xs font-semibold">
              <Eye className="w-4 h-4" />
              <span>Client-Side BYOK</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Your personal OpenAI, Claude, Gemini, DeepSeek, and OpenRouter keys are encrypted in local IndexedDB using Web Crypto AES-GCM.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-zinc-900/40 border border-white/[0.08] space-y-1.5">
            <div className="flex items-center gap-2 text-purple-400 text-xs font-semibold">
              <ShieldCheck className="w-4 h-4" />
              <span>Razorpay 256-bit SSL</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Payments are processed directly by Razorpay. FastAC never collects or stores credit card numbers.
            </p>
          </div>
        </div>

        {/* Two-Column Editorial Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 pt-4">
          {/* Sticky Table of Contents Sidebar */}
          <aside className="lg:col-span-4 hidden lg:block">
            <div className="sticky top-24 space-y-3 p-4 rounded-xl bg-zinc-900/30 border border-white/[0.06] text-xs">
              <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-400 font-semibold block">
                Table of Contents
              </span>
              <nav className="space-y-1.5">
                {sections.map((s) => (
                  <a
                    key={s.id}
                    href={`#${s.id}`}
                    className="flex items-center justify-between text-zinc-400 hover:text-white transition py-1 text-[11px]"
                  >
                    <span>{s.title}</span>
                    <ChevronRight className="w-3 h-3 text-zinc-600" />
                  </a>
                ))}
              </nav>
            </div>
          </aside>

          {/* Policy Text Column */}
          <div className="lg:col-span-8 space-y-10 text-xs text-zinc-300 leading-relaxed">
            <section id="sec-1" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">01.</span>
                Introduction &amp; Scope
              </h2>
              <p>
                FastAC (&quot;FastAC&quot;, &quot;we&quot;, &quot;our&quot;, or &quot;us&quot;) provides an autonomous developer companion, browser extension, and web portal designed to assist software engineers with problem comprehension, algorithm generation, multi-file code synthesis, and indentation-safe Monaco editor injection.
              </p>
              <p>
                This Privacy Policy explains how personal and technical information is collected, processed, and safeguarded when you access the FastAC website, portal, or browser extension.
              </p>
            </section>

            <section id="sec-2" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">02.</span>
                Information We Collect
              </h2>
              <p>
                We adhere strictly to the principle of data minimization:
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                <li>
                  <strong className="text-white">Account Information:</strong> When you register, we collect your display name, email address, password hash (argon2/bcrypt encrypted), and authentication provider (e.g., standard email or OAuth).
                </li>
                <li>
                  <strong className="text-white">Extension Device Telemetry:</strong> To enforce device licensing quotas (1 device on Free/Core Pass, 3 devices on AutoPilot Pass), we register an anonymized hardware/browser fingerprint (browser type, operating system family, extension version, and last active timestamp).
                </li>
                <li>
                  <strong className="text-white">Transaction Logs:</strong> For payment auditing, we store Razorpay order IDs, payment IDs, and transaction timestamps. We do NOT store card numbers, CVVs, or bank login credentials.
                </li>
                <li>
                  <strong className="text-white">Transient AST Solves:</strong> When an AI request is submitted, problem text and language identifiers are processed transiently in memory to generate the solution and are purged immediately after execution.
                </li>
              </ul>
            </section>

            <section id="sec-3" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">03.</span>
                Browser Extension Permissions &amp; Safety
              </h2>
              <p>
                The FastAC Chrome extension complies with Google Manifest V3 and requests only minimal required permissions:
              </p>
              <div className="rounded-xl border border-white/[0.08] bg-zinc-900/40 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-indigo-400">activeTab</span>
                  <span className="text-zinc-400 text-[11px]">Read active competitive problem statements</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-indigo-400">storage</span>
                  <span className="text-zinc-400 text-[11px]">Store local JWT token &amp; BYOK preferences locally</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="font-mono text-indigo-400">clipboardWrite</span>
                  <span className="text-zinc-400 text-[11px]">1-click sanitized snippet copying</span>
                </div>
              </div>
              <p>
                The extension only activates on authorized problem-solving domains (codechef.com and leetcode.com) and the FastAC web portal, and never monitors personal web browsing, financial portals, or social media.
              </p>
            </section>

            <section id="sec-4" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">04.</span>
                Bring Your Own Key (BYOK) Data Handling
              </h2>
              <p>
                AutoPilot Pass subscribers who enter personal API keys (OpenAI, Anthropic Claude, Google Gemini, DeepSeek, or OpenRouter) keep keys encrypted locally in browser IndexedDB with non-extractable Web Crypto AES-GCM keys. Keys are sent ephemerally over TLS only for active request dispatch and are never saved in FastAC databases or server logs.
              </p>
            </section>

            <section id="sec-5" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">05.</span>
                Data Retention &amp; Deletion
              </h2>
              <p>
                You maintain full ownership of your data. You may request complete account deletion at any time by contacting our support team or through your dashboard settings. Upon deletion, all device fingerprints, active sessions, and profile records are irrevocably deleted from our database within 48 hours.
              </p>
            </section>

            <section id="sec-6" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">06.</span>
                Security &amp; Encryption
              </h2>
              <p>
                FastAC utilizes industry-standard TLS 1.3 encryption in transit, strict HTTP headers (HSTS, CSP, X-Frame-Options), JWT tokens signed with secure secrets, and regular dependency vulnerability scanning.
              </p>
            </section>

            <section id="sec-7" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">07.</span>
                Compliance &amp; Contact Information
              </h2>
              <p>
                For privacy inquiries, audit requests, or data removal, please contact our Data Protection Officer at:
              </p>
              <div className="p-3.5 rounded-lg bg-zinc-900 border border-white/[0.08] font-mono text-xs text-indigo-300">
                privacy@fastac.dev • FastAC Platform Legal
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* Footer with Generous Breathing Room */}
      <footer className="border-t border-zinc-800/80 pt-16 pb-28 sm:pb-36 px-6 lg:px-12 flex flex-col sm:flex-row items-center justify-between text-xs sm:text-sm text-zinc-400 gap-6 mt-16">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-white">FastAC</span>
          <span>•</span>
          <span>Autonomous in-editor companion</span>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-6 text-xs sm:text-sm text-zinc-400">
          <Link href="/" className="hover:text-white transition">
            Home
          </Link>
          <Link href="/terms" className="hover:text-white transition">
            Terms of Service
          </Link>
          <Link href="/refund" className="hover:text-white transition">
            Cancellation &amp; Refund
          </Link>
          <Link href="/pricing" className="hover:text-white transition">
            Pricing
          </Link>
        </div>
        <div className="text-zinc-500 text-xs">
          © {new Date().getFullYear()} FastAC. All rights reserved.
        </div>
      </footer>
    </div>
  );
}
