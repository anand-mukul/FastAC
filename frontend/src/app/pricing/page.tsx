"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Sparkles,
  ArrowLeft,
  ArrowRight,
  Clock,
  KeyRound,
  Flame,
  CheckCircle2,
} from "lucide-react";
import { PricingTable } from "@/components/PricingTable";
import { ExtensionModal } from "@/components/extension-modal";
import { ChromeIcon } from "@/components/ui/icons";
import { Faq, FaqItem } from "@/components/ui/faq";
import { useAuth } from "@/lib/auth-context";

const pricingFaqItems: FaqItem[] = [
  {
    id: "sprint-vs-sub",
    category: "Billing",
    question: "How do Sprint Passes work compared to monthly subscriptions?",
    answer:
      "Unlike traditional SaaS subscriptions that quietly charge your card every month, FastAC uses transparent Sprint Passes. You pay flat ₹21 for 24 hours (ideal for a coding session or interview) or ₹61 for a full week. When the pass expires, you simply revert to the Free Tier with zero automated card debits.",
  },
  {
    id: "expiration",
    category: "Access",
    question: "What happens when my pass expires?",
    answer:
      "When your 24-hour or 7-day pass period ends, your account seamlessly transitions back to the Free Tier (5 solves/day). None of your saved settings, history, or extension pairing are lost.",
  },
  {
    id: "byok-details",
    category: "Keys",
    question: "What is BYOK (Bring Your Own Key) on the AutoPilot Pass?",
    answer:
      "AutoPilot Pass users can connect their personal API keys (OpenAI, Anthropic Claude, Google Gemini, DeepSeek, or OpenRouter). When BYOK is enabled, your daily managed solve quota is bypassed cleanly with zero FastAC server key storage.",
  },
  {
    id: "devices",
    category: "Devices",
    question: "Can I use FastAC on both my laptop and desktop?",
    answer:
      "Yes. The AutoPilot Pass supports up to 3 simultaneously registered extension devices (2 concurrent active sessions). The Core Pass and Free Tier support 1 active device, which you can manage in your dashboard.",
  },
  {
    id: "codechef-only",
    category: "Platform",
    question: "Which platforms does FastAC support?",
    answer:
      "FastAC supports CodeChef practice problems, rated contests, and CodeChef Cloud Workspaces (codechef.com). It integrates directly with web Monaco and CodeMirror editors, reads constraints and sample test cases, and prevents TLE with language-specific Fast I/O.",
  },
  {
    id: "security",
    category: "Security",
    question: "Are payments secure?",
    answer:
      "All transactions are securely handled by Razorpay with bank-grade 256-bit SSL encryption and instant webhook verification. We never store or see your credit or debit card details.",
  },
];

function PricingContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const initialCoupon = (searchParams.get("coupon") || searchParams.get("coupon_code") || "").toUpperCase();
  const initialPlanId = (searchParams.get("plan_id") || "").toUpperCase();
  const autoCheckout = searchParams.get("checkout") === "1";

  return (
    <div className="min-h-screen bg-[#08090a] text-zinc-100 flex flex-col font-sans selection:bg-zinc-800 selection:text-white relative">
      {/* Structural Grid Background */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#27272a15_1px,transparent_1px),linear-gradient(to_bottom,#27272a15_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)]" />
      </div>

      {/* Top Navigation */}
      <header className="h-16 border-b border-zinc-800/80 px-6 lg:px-12 flex items-center justify-between sticky top-0 bg-[#08090a]/85 backdrop-blur-md z-30">
        <Link href="/" className="flex items-center gap-2.5 group">
          <div className="w-7 h-7 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-white group-hover:border-zinc-700 transition">
            <Sparkles className="w-3.5 h-3.5 text-zinc-300" />
          </div>
          <span className="font-semibold text-sm tracking-tight text-white">FastAC</span>
        </Link>

        <div className="flex items-center gap-3">
          <ExtensionModal>
            <button className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-medium border border-zinc-800 transition cursor-pointer">
              <ChromeIcon className="w-3.5 h-3.5 text-zinc-400" />
              <span>Get Extension</span>
            </button>
          </ExtensionModal>

          <Link
            href="/dashboard"
            className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-medium flex items-center gap-1.5 border border-zinc-800 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Dashboard</span>
          </Link>

          {user ? (
            <Link
              href="/dashboard?tab=overview"
              className="px-3.5 py-1.5 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold flex items-center gap-1.5 transition shadow-sm"
            >
              <span>{user.display_name || "My Account"}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          ) : (
            <Link
              href="/login"
              className="px-3.5 py-1.5 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold flex items-center gap-1.5 transition shadow-sm"
            >
              <span>Sign In</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>
      </header>

      {/* Main Pricing Section */}
      <main className="flex-1 py-20 px-6 lg:px-12 max-w-6xl mx-auto w-full space-y-20 relative z-10">
        {/* Hero Section */}
        <div className="text-center space-y-4 max-w-3xl mx-auto">
          <div className="flex items-center justify-center gap-2 text-xs font-mono text-zinc-400">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span>TRANSPARENT CONTEST PASSES</span>
          </div>

          <h1 className="text-4xl sm:text-6xl font-bold tracking-[-0.03em] text-zinc-50 leading-[1.08]">
            High-Speed CodeChef Contest Passes
          </h1>

          <p className="text-base sm:text-lg text-zinc-400 max-w-2xl mx-auto leading-relaxed">
            Get 24-hour contest passes for Starters &amp; Cook-Offs or 7-day autonomous passes. Activate instantly via Razorpay with zero auto-renewal traps.
          </p>

          <div className="pt-2 flex flex-wrap items-center justify-center gap-4 sm:gap-6 text-xs text-zinc-400 font-mono">
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Instant Webhook Activation</span>
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Zero Card Data Stored</span>
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>Expires Safely to Free Tier</span>
            </div>
          </div>
        </div>

        {/* Pricing Table Component */}
        <PricingTable
          initialCoupon={initialCoupon}
          initialPlanId={initialPlanId}
          autoCheckout={autoCheckout}
        />

        {/* 3 Core Highlights (Linear Elevated Cards) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 w-full">
          <div className="p-7 rounded-2xl bg-zinc-900/40 border border-zinc-800 space-y-3">
            <div className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-white">
              <Clock className="w-4 h-4 text-zinc-300" />
            </div>
            <h3 className="text-sm font-semibold text-white">Contest-Ready Flexibility</h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Competing in a CodeChef Starters, Cook-Off, or working through your Division practice problems? Grab a 24-hour Sprint Pass for just ₹21.
            </p>
          </div>

          <div className="p-7 rounded-2xl bg-zinc-900/40 border border-zinc-800 space-y-3">
            <div className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-white">
              <Flame className="w-4 h-4 text-zinc-300" />
            </div>
            <h3 className="text-sm font-semibold text-white">Save 58% on AutoPilot</h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              The 7-day AutoPilot Pass gives you 168 hours of continuous autonomous execution for ₹61 — effectively just ~₹8.7/day.
            </p>
          </div>

          <div className="p-7 rounded-2xl bg-zinc-900/40 border border-zinc-800 space-y-3">
            <div className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-white">
              <KeyRound className="w-4 h-4 text-zinc-300" />
            </div>
            <h3 className="text-sm font-semibold text-white">Unlimited Solves with BYOK</h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Plug in your own OpenAI, Anthropic Claude, Google Gemini, DeepSeek, or OpenRouter keys inside the encrypted extension vault to bypass daily quota caps.
            </p>
          </div>
        </div>

        {/* FAQ Section */}
        <div className="max-w-4xl mx-auto space-y-8 pt-8 w-full">
          <div className="text-center space-y-2">
            <span className="text-xs font-mono text-zinc-500 uppercase tracking-widest block">
              QUESTIONS &amp; ANSWERS
            </span>
            <h2 className="text-3xl font-bold tracking-[-0.02em] text-zinc-50">
              Everything You Need to Know
            </h2>
          </div>

          <Faq items={pricingFaqItems} defaultOpenId="sprint-vs-sub" />
        </div>
      </main>

      {/* Clean, Organized Footer */}
      <footer className="mt-auto border-t border-zinc-800 bg-[#08090a] pt-24 pb-32 px-6 lg:px-12 relative z-10">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between text-xs sm:text-sm text-zinc-400 gap-6">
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
            <Link href="/refund" className="hover:text-white transition">
              Cancellation &amp; Refund
            </Link>
            <Link href="/dashboard" className="hover:text-white transition">
              Dashboard
            </Link>
          </div>
          <div className="text-zinc-500 text-xs">
            © {new Date().getFullYear()} FastAC. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function PricingPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#08090a]" />}>
      <PricingContent />
    </Suspense>
  );
}
