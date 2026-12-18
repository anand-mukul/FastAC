import React from "react";
import Link from "next/link";
import { Zap, CheckCircle2, Globe, PackageX } from "lucide-react";
import type { Metadata } from "next";
import { PublicPolicyShell, SUPPORT_EMAIL } from "@/components/public/policy-layout";

export const metadata: Metadata = {
  title: "Shipping & Digital Delivery Policy — FastAC",
  description:
    "FastAC Shipping & Delivery Policy. All Sprint Passes and browser extension packages are 100% digital with instant automated activation.",
};

const sections = [
  { id: "sec-1", title: "01. 100% Digital Software Delivery" },
  { id: "sec-2", title: "02. Activation & Fulfillment Timeline" },
  { id: "sec-3", title: "03. Shipping Charges & Taxes" },
  { id: "sec-4", title: "04. Delivery Troubleshooting & Support" },
];

export default function ShippingDeliveryPage() {
  const lastUpdated = "December 18, 2026";

  return (
    <PublicPolicyShell
      badgeLabel="Delivery"
      kickerIcon={<Zap className="w-3.5 h-3.5" />}
      kickerColorClass="text-emerald-400"
      kickerText="Instant Digital Fulfillment"
      title="Shipping &amp; Digital Delivery Policy"
      subtitle={`Last Updated: ${lastUpdated} • Instant Automated SaaS Entitlement Fulfillment`}
      sections={sections}
      highlights={
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-zinc-900/45 border border-zinc-800/80 space-y-1.5">
            <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
              <Zap className="w-4 h-4" />
              <span>Instant Activation (&lt; 2s)</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Passes provision directly to your account immediately after Razorpay signature &amp; webhook verification.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-zinc-900/45 border border-zinc-800/80 space-y-1.5">
            <div className="flex items-center gap-2 text-zinc-200 text-xs font-medium">
              <PackageX className="w-4 h-4" />
              <span>Zero Physical Shipping</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              FastAC is a purely digital cloud software service &amp; browser extension. No physical items or couriers are dispatched.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-zinc-900/45 border border-zinc-800/80 space-y-1.5">
            <div className="flex items-center gap-2 text-zinc-200 text-xs font-medium">
              <Globe className="w-4 h-4" />
              <span>₹0 Delivery Fee</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              No packaging, courier, or hidden handling charges apply on top of the listed INR Sprint Pass price.
            </p>
          </div>
        </div>
      }
    >
      <section id="sec-1" className="space-y-3 scroll-mt-24">
        <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <span className="text-zinc-500 font-mono text-xs tabular-nums">01.</span>
          100% Digital Software &amp; Service Delivery
        </h2>
        <p>
          FastAC provides purely digital software products—specifically cloud AI problem-solving entitlements (&quot;Sprint Passes&quot;) and the downloadable FastAC Chromium extension package. Because no physical goods are sold or shipped, physical courier shipping timelines and postal addresses do not apply.
        </p>
      </section>

      <section id="sec-2" className="space-y-3 scroll-mt-24">
        <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <span className="text-zinc-500 font-mono text-xs tabular-nums">02.</span>
          Activation &amp; Fulfillment Timeline
        </h2>
        <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
          <li>
            <strong className="text-white">Immediate Account Unlock:</strong> Upon successful checkout completion in Razorpay, your Core Pass (24h) or AutoPilot Pass (7 days) activates automatically within seconds on your registered account and synced extension sessions.
          </li>
          <li>
            <strong className="text-white">Webhook Fail-Safe Recovery:</strong> Even if your browser closes immediately after authorizing UPI or card payment, server-side Razorpay webhook verification provisions your pass automatically.
          </li>
          <li>
            <strong className="text-white">Extension Package Delivery:</strong> The latest verified extension ZIP bundle is available for direct digital download anytime on <span className="font-mono text-zinc-100">https://fastac.vercel.app</span>.
          </li>
        </ul>
      </section>

      <section id="sec-3" className="space-y-3 scroll-mt-24">
        <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <span className="text-zinc-500 font-mono text-xs tabular-nums">03.</span>
          Delivery Fees &amp; Confirmation Receipts
        </h2>
        <p>
          Digital fulfillment carries <strong>₹0 delivery fee</strong>. You can verify active pass validity and download/view transaction references anytime inside{" "}
          <Link href="/dashboard/billing" className="text-zinc-200 underline underline-offset-4 decoration-zinc-700 hover:text-white">
            Dashboard Billing History
          </Link>
          .
        </p>
      </section>

      <section id="sec-4" className="space-y-3 scroll-mt-24">
        <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <span className="text-zinc-500 font-mono text-xs tabular-nums">04.</span>
          Delayed Activation Support
        </h2>
        <p>
          In the rare event a payment settles in your bank without reflecting under your active pass within 5 minutes, write to us with your Razorpay Payment ID or Order ID:
        </p>
        <div className="p-4 rounded-xl bg-zinc-900/70 border border-zinc-800 font-mono text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <a href={`mailto:${SUPPORT_EMAIL}`} className="text-zinc-100 underline underline-offset-4 decoration-zinc-600 hover:text-white">
              {SUPPORT_EMAIL}
            </a>
          </div>
          <span className="text-zinc-400">Response within 24 business hours</span>
        </div>
      </section>
    </PublicPolicyShell>
  );
}
