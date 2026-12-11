import React from "react";
import Link from "next/link";
import { Sparkles, ArrowLeft, Scale, AlertCircle, CheckCircle2, ChevronRight } from "lucide-react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Service & Conditions — FastAC",
  description:
    "Official FastAC Terms of Service, platform usage guidelines, sprint pass terms, and developer fair-use policies.",
};

const sections = [
  { id: "sec-1", title: "01. Acceptance of Terms" },
  { id: "sec-2", title: "02. License Grant & Quotas" },
  { id: "sec-3", title: "03. Sprint Passes & Billing" },
  { id: "sec-4", title: "04. Acceptable Use & Conduct" },
  { id: "sec-5", title: "05. Intellectual Property" },
  { id: "sec-6", title: "06. Liability & Disclaimer" },
  { id: "sec-7", title: "07. Governing Law & Contact" },
];

export default function TermsPage() {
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
            TERMS
          </span>
        </Link>

        <div className="flex items-center gap-4">
          <Link
            href="/privacy"
            className="text-xs text-zinc-400 hover:text-white transition hidden sm:inline"
          >
            Privacy Policy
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
            <Scale className="w-3.5 h-3.5" />
            <span>Developer Terms of Agreement</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Terms of Service &amp; Conditions
          </h1>
          <p className="text-xs text-zinc-400 font-mono">
            Last Updated: {lastUpdated} • Applicable to Web Portal &amp; Chromium Extension
          </p>
        </div>

        {/* Policy Highlights */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 my-8 max-w-4xl">
          <div className="p-4 rounded-xl bg-zinc-900/40 border border-white/[0.08] space-y-1.5">
            <div className="flex items-center gap-2 text-indigo-400 text-xs font-semibold">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Full Ownership of Generated Code</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              You own all intellectual property rights to the source code generated, refactored, or synthesized by FastAC.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-zinc-900/40 border border-white/[0.08] space-y-1.5">
            <div className="flex items-center gap-2 text-amber-400 text-xs font-semibold">
              <AlertCircle className="w-4 h-4" />
              <span>Fair Use in Contests</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Users must comply with individual contest rules and institutional honor codes when participating in evaluated tests.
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
                Acceptance of Terms
              </h2>
              <p>
                By creating an account, installing the FastAC Chrome extension, or purchasing a Sprint Pass on the FastAC platform, you agree to be bound by these Terms of Service. If you do not agree to these terms, you must not access or use the software.
              </p>
            </section>

            <section id="sec-2" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">02.</span>
                Platform Description &amp; License Grant
              </h2>
              <p>
                FastAC grants you a limited, non-exclusive, non-transferable, revocable license to use the FastAC platform and browser extension for personal or internal software development purposes, strictly in accordance with your active plan quotas:
              </p>
              <ul className="list-disc pl-5 space-y-1 text-zinc-300">
                <li><strong>Free Community Tier:</strong> 5 AI problem-solving requests/day, 1 registered browser device.</li>
                <li><strong>Core Pass:</strong> 25 AI problem-solving requests/day, 1 registered browser device, 24-hour validity.</li>
                <li><strong>AutoPilot Pass:</strong> 100 AI problem-solving requests/day (unlimited with BYOK), 3 registered browser devices, 7-day validity.</li>
              </ul>
            </section>

            <section id="sec-3" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">03.</span>
                Sprint Passes &amp; Payment Terms
              </h2>
              <p>
                FastAC operates on a modern <strong>Sprint Pass</strong> billing model rather than automated recurring debits:
              </p>
              <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                <li>Sprint Passes are one-time fixed duration access windows (24 hours for Core Pass, 7 days for AutoPilot Pass).</li>
                <li>We do <strong>not</strong> enroll your card in automated monthly renewals or standing mandates.</li>
                <li>All payments are securely processed via Razorpay in INR (₹) inclusive of applicable taxes.</li>
                <li>Upon pass expiration, your account gracefully transitions back to the Free Community Tier without service disruption or penalty fees.</li>
              </ul>
            </section>

            <section id="sec-4" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">04.</span>
                Acceptable Use &amp; Code of Conduct
              </h2>
              <p>You agree NOT to:</p>
              <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                <li>Attempt to reverse-engineer, decompile, or intercept proprietary AST parsing and EPC-PFS algorithms.</li>
                <li>Share session tokens, handoff codes, or proxy endpoints with unauthorized third parties to bypass device limits.</li>
                <li>Execute automated denial-of-service, rapid-fire bot scraping, or malicious scripts against FastAC backend APIs.</li>
                <li>Violate applicable platform honor codes, contest rules, or employment evaluation guidelines where AI assistance is expressly prohibited.</li>
              </ul>
            </section>

            <section id="sec-5" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">05.</span>
                Intellectual Property
              </h2>
              <p>
                FastAC claims zero intellectual property or ownership rights over the code snippets, algorithmic solutions, and project files generated through the companion. All output produced during your usage remains entirely your intellectual property.
              </p>
            </section>

            <section id="sec-6" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">06.</span>
                Warranty Disclaimer &amp; Limitation of Liability
              </h2>
              <p>
                The platform and extension are provided &quot;as is&quot; without warranties of any kind, whether express or implied. FastAC does not warrant that solution outputs will achieve 100% acceptance scores on all arbitrary competitive benchmarks or that execution will be uninterrupted. In no event shall FastAC be liable for indirect, incidental, or consequential damages exceeding the amount paid for your current pass.
              </p>
            </section>

            <section id="sec-7" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">07.</span>
                Governing Law &amp; Contact Us
              </h2>
              <p>
                These Terms shall be governed by and construed in accordance with the laws of India. Any disputes arising under these Terms shall be subject to the exclusive jurisdiction of the competent courts in India.
              </p>
              <div className="p-3.5 rounded-lg bg-zinc-900 border border-white/[0.08] font-mono text-xs text-indigo-300">
                legal@fastac.dev • FastAC Platform Compliance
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
          <Link href="/privacy" className="hover:text-white transition">
            Privacy Policy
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
