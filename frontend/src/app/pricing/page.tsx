"use client";

import React, { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Mail } from "lucide-react";
import { PricingTable } from "@/components/PricingTable";
import { Faq, FaqItem } from "@/components/ui/faq";
import { SUPPORT_EMAIL } from "@/components/public/policy-layout";
import { SiteHeader } from "@/components/landing/site-header";

const pricingFaqItems: FaqItem[] = [
  {
    id: "billing-model",
    category: "Billing",
    question: "Are Core Pass and AutoPilot Pass auto-renewing subscriptions?",
    answer:
      "No. Both paid passes are strictly one-time digital access passes billed in INR through Razorpay. When your 24-hour or 7-day pass expires, your account reverts automatically to the Free Tier without any recurring charges or auto-debit.",
  },
  {
    id: "delivery-timing",
    category: "Delivery",
    question: "How quickly is my pass activated after payment?",
    answer:
      "Immediately after Razorpay payment verification completes, your account tier and updated daily quotas become active in real time across the dashboard and Chrome extension.",
  },
  {
    id: "payment-methods",
    category: "Payments",
    question: "Which payment methods are accepted?",
    answer:
      "We accept UPI, NetBanking, credit and debit cards, and supported wallets via Razorpay Standard Checkout.",
  },
  {
    id: "refund-policy",
    category: "Refunds",
    question: "How do cancellations or refunds work?",
    answer:
      "Because passes provide immediate access to AI compute and cloud synthesis quotas, activated passes are non-refundable except in verified cases of duplicate payment or failed provisioning. See our Refund Policy for details.",
  },
];

function PricingPageContent() {
  const searchParams = useSearchParams();
  const initialCoupon = (searchParams.get("coupon") || searchParams.get("coupon_code") || "").toUpperCase();
  const initialPlanId = (searchParams.get("plan_id") || "").toUpperCase();
  const autoCheckout = searchParams.get("checkout") === "1";

  return (
    <div className="dark min-h-screen bg-[#09090b] text-zinc-100 antialiased selection:bg-zinc-800 selection:text-zinc-50 flex flex-col">
      <SiteHeader />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-14 pb-20 space-y-16">
        {/* Title */}
        <section className="max-w-2xl space-y-3">
          <div className="text-xs font-mono text-zinc-500">
            Pricing &middot; One-time digital passes
          </div>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-zinc-50">
            Simple sprint pricing in INR
          </h1>
          <p className="text-sm sm:text-base text-zinc-400 leading-relaxed">
            Start on the Free Tier with 5 daily solves, or activate a 24-hour or 7-day pass via Razorpay whenever you need multi-file Cloud Lab synthesis and BYOK access. No recurring billing.
          </p>
        </section>

        {/* Pricing Table */}
        <section>
          <PricingTable
            initialCoupon={initialCoupon}
            initialPlanId={initialPlanId}
            autoCheckout={autoCheckout}
          />
        </section>

        {/* Concise Spec Row */}
        <section className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-zinc-800/80 border border-zinc-800/80 rounded-xl bg-[#0d0d10]">
          <div className="p-5 space-y-1.5">
            <h2 className="text-xs font-medium text-zinc-200">
              Instant delivery
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Passes provision immediately upon payment signature verification. No physical shipments apply.
            </p>
          </div>
          <div className="p-5 space-y-1.5">
            <h2 className="text-xs font-medium text-zinc-200">
              Zero auto-renewal
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Each pass covers a fixed 24-hour or 7-day window. No cards are stored for silent future debits.
            </p>
          </div>
          <div className="p-5 space-y-1.5">
            <h2 className="text-xs font-medium text-zinc-200">
              Direct billing support
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Duplicate charge or failed activation? Email{" "}
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="text-zinc-200 underline underline-offset-4 decoration-zinc-700 hover:text-white"
              >
                {SUPPORT_EMAIL}
              </a>
              .
            </p>
          </div>
        </section>

        {/* Pricing FAQ */}
        <section className="max-w-3xl space-y-5">
          <h2 className="text-xl font-semibold tracking-tight text-zinc-50">
            Frequently asked questions
          </h2>
          <Faq items={pricingFaqItems} defaultOpenId="billing-model" />
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-zinc-800/80 py-8 px-4 sm:px-6 text-xs text-zinc-500">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-zinc-300 font-medium">FastAC</span>
            <span>&copy; {new Date().getFullYear()}</span>
            <span>&middot;</span>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="inline-flex items-center gap-1.5 hover:text-zinc-200 transition-colors"
            >
              <Mail className="w-3 h-3" />
              {SUPPORT_EMAIL}
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/privacy" className="hover:text-zinc-200 transition-colors">
              Privacy
            </Link>
            <Link href="/terms" className="hover:text-zinc-200 transition-colors">
              Terms
            </Link>
            <Link href="/refund" className="hover:text-zinc-200 transition-colors">
              Refunds
            </Link>
            <Link href="/shipping" className="hover:text-zinc-200 transition-colors">
              Delivery
            </Link>
            <Link href="/contact" className="hover:text-zinc-200 transition-colors">
              Contact
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function PricingPage() {
  return (
    <Suspense fallback={<div className="dark min-h-screen bg-[#09090b]" />}>
      <PricingPageContent />
    </Suspense>
  );
}
