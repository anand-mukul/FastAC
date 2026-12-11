import React from "react";
import Link from "next/link";
import { Sparkles, ArrowLeft, RotateCcw, Clock, ShieldCheck, CheckCircle2, ChevronRight } from "lucide-react";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Cancellation & Refund Policy — FastAC",
  description:
    "Official FastAC Cancellation & Refund Policy. Understand our zero auto-debit guarantee, refund eligibility, and Razorpay settlement timelines.",
};

const sections = [
  { id: "sec-1", title: "01. Pass Model Overview" },
  { id: "sec-2", title: "02. Cancellation Policy" },
  { id: "sec-3", title: "03. Refund Eligibility" },
  { id: "sec-4", title: "04. Non-Refundable Cases" },
  { id: "sec-5", title: "05. Refund Process & Settlement" },
];

export default function RefundPage() {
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
            REFUND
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
            href="/terms"
            className="text-xs text-zinc-400 hover:text-white transition hidden sm:inline"
          >
            Terms of Service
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
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded bg-zinc-900 border border-zinc-800 text-emerald-400 text-xs font-mono">
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Customer-First Refund Protection</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Cancellation &amp; Refund Policy
          </h1>
          <p className="text-xs text-zinc-400 font-mono">
            Last Updated: {lastUpdated} • Razorpay Verified Guidelines
          </p>
        </div>

        {/* 3 Core Guarantees */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 my-8 max-w-4xl">
          <div className="p-4 rounded-xl bg-zinc-900/40 border border-white/[0.08] space-y-1.5">
            <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
              <CheckCircle2 className="w-4 h-4" />
              <span>No Auto-Debits</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Passes are strictly one-time payments. Your card will NEVER be charged automatically on renewal.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-zinc-900/40 border border-white/[0.08] space-y-1.5">
            <div className="flex items-center gap-2 text-indigo-400 text-xs font-semibold">
              <Clock className="w-4 h-4" />
              <span>24-Hour Review Window</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              If you experience technical issues and have 0 solves consumed, full refunds are issued with zero hassle.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-zinc-900/40 border border-white/[0.08] space-y-1.5">
            <div className="flex items-center gap-2 text-purple-400 text-xs font-semibold">
              <ShieldCheck className="w-4 h-4" />
              <span>5–7 Day Bank Settlement</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Approved refunds are credited directly back to your source account via Razorpay within 5–7 business days.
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
                Subscription &amp; Pass Model Overview
              </h2>
              <p>
                At FastAC, we reject deceptive auto-renewal tactics. All paid access is structured as fixed-duration <strong>Sprint Passes</strong>:
              </p>
              <ul className="list-disc pl-5 space-y-1 text-zinc-300">
                <li><strong>Core Pass (₹21):</strong> 24-hour access window.</li>
                <li><strong>AutoPilot Pass (₹61):</strong> 7-day (168-hour) access window.</li>
              </ul>
              <p>
                Because our passes are one-time purchases and do not enroll you in an automatic recurring subscription, you never have to worry about surprise charges after your pass expires.
              </p>
            </section>

            <section id="sec-2" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">02.</span>
                Cancellation Policy
              </h2>
              <p>
                You do not need to submit a formal cancellation request to stop future payments. Once your active pass validity expires, your account automatically returns to the Free Community Tier without any action required.
              </p>
              <p>
                If you wish to terminate an active pass immediately or revoke device access, you can do so at any time directly through your <Link href="/dashboard/subscription" className="text-indigo-400 underline">Dashboard Subscription</Link> panel.
              </p>
            </section>

            <section id="sec-3" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">03.</span>
                Refund Eligibility
              </h2>
              <p>We provide full refunds under the following circumstances:</p>
              <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                <li>
                  <strong className="text-white">Payment Gateway / Webhook Errors:</strong> If payment was debited from your bank or card via Razorpay, but your pass failed to activate on the platform due to an API timeout, we will activate the pass or refund 100% of the transaction upon verification.
                </li>
                <li>
                  <strong className="text-white">Unused Pass Window (24 Hours):</strong> If you purchase a pass by mistake and have consumed <strong>zero (0) AI solves</strong>, you may request a 100% refund within 24 hours of purchase.
                </li>
                <li>
                  <strong className="text-white">Platform Downtime:</strong> In the event of a verified FastAC backend outage lasting longer than 4 consecutive hours during your active pass validity, you may receive a full refund or an equivalent pass extension.
                </li>
              </ul>
            </section>

            <section id="sec-4" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">04.</span>
                Non-Refundable Circumstances
              </h2>
              <p>Refunds cannot be granted in the following scenarios:</p>
              <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
                <li>The pass validity period has naturally expired after active usage.</li>
                <li>Multiple AI solves have already been consumed and processed.</li>
                <li>Account suspension or termination due to violation of our Terms of Service (such as reverse engineering or automated API abuse).</li>
              </ul>
            </section>

            <section id="sec-5" className="space-y-3 scroll-mt-24">
              <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-white/[0.06] pb-2">
                <span className="text-indigo-400 font-mono text-xs">05.</span>
                How to Request a Refund
              </h2>
              <p>
                To initiate a refund, please send an email to our support team with your transaction details:
              </p>
              <div className="p-4 rounded-xl bg-zinc-900 border border-white/[0.08] space-y-2 font-mono text-xs text-zinc-300">
                <div><strong>Email:</strong> <span className="text-indigo-300">support@fastac.dev</span></div>
                <div><strong>Subject Line:</strong> Refund Request - [Your Registered Email]</div>
                <div><strong>Required Info:</strong> Razorpay Payment ID or Order Reference ID, date of payment, and brief description of issue.</div>
              </div>
              <p>
                Our finance team reviews all requests within <strong>24 business hours</strong>. Once approved, Razorpay credits the funds back to your original source within <strong>5–7 business days</strong> depending on your bank&apos;s settlement schedule.
              </p>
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
          <Link href="/terms" className="hover:text-white transition">
            Terms of Service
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
