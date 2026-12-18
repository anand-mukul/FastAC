import React from "react";
import Link from "next/link";
import { Mail, Clock, ShieldCheck, LifeBuoy, ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import { PublicPolicyShell, SUPPORT_EMAIL } from "@/components/public/policy-layout";

export const metadata: Metadata = {
  title: "Contact Us — FastAC Support",
  description:
    "Contact FastAC digital support for Razorpay payment inquiries, refund requests, account activation help, or technical assistance.",
};

export default function ContactPage() {
  return (
    <PublicPolicyShell
      badgeLabel="Support"
      kickerIcon={<LifeBuoy className="w-3.5 h-3.5" />}
      kickerText="Online Support Desk"
      title="Contact FastAC Digital Support"
      subtitle="Online Developer Support • Billing, Refunds &amp; Technical Assistance"
    >
      <div className="max-w-4xl space-y-8">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Primary Support Email Card */}
          <div className="p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800 space-y-4">
            <div className="w-9 h-9 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-200">
              <Mail className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-white">Direct Email Support</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                For payment verification, refund requests, account deletion, or technical help, write directly to our support inbox.
              </p>
            </div>
            <div className="pt-2">
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 font-mono text-xs font-semibold transition"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{SUPPORT_EMAIL}</span>
              </a>
            </div>
          </div>

          {/* Support Hours & Portal Card */}
          <div className="p-6 rounded-2xl bg-zinc-900/50 border border-zinc-800 space-y-4">
            <div className="w-10 h-10 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-emerald-400">
              <Clock className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-white">Response SLA &amp; Support Portal</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                All billing, Razorpay webhook recovery, and refund inquiries are reviewed within <strong>24 business hours</strong> (Monday–Saturday).
              </p>
            </div>
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <Link
                href="/dashboard/support"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-white text-xs font-semibold transition"
              >
                <span>Open In-App Support Tickets</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>

        {/* Billing Escalation Tips for Fast Resolution */}
        <div className="p-6 rounded-2xl bg-zinc-900/35 border border-zinc-800/80 space-y-4 text-xs text-zinc-300 leading-relaxed">
          <div className="flex items-center gap-2 text-white font-semibold text-sm">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>How to Get Fastest Resolution for Payment or Refund Queries</span>
          </div>
          <ul className="list-disc pl-5 space-y-1.5 text-zinc-400">
            <li>Include the email address registered on your FastAC account.</li>
            <li>Attach your Razorpay Order ID (<code className="text-zinc-200 font-mono">order_...</code>) or Payment ID (<code className="text-zinc-200 font-mono">pay_...</code>) visible in your Razorpay receipt or Dashboard Billing page.</li>
            <li>Briefly mention the issue (e.g., pass activation delay, accidental purchase with zero usage, or duplicate charge).</li>
          </ul>
          <div className="pt-2 flex flex-wrap gap-4 text-[11px] font-mono border-t border-zinc-800/80">
            <Link href="/refund" className="text-zinc-200 underline underline-offset-4 decoration-zinc-700 hover:text-white">
              Read Cancellation &amp; Refund Policy →
            </Link>
            <Link href="/shipping" className="text-zinc-200 underline underline-offset-4 decoration-zinc-700 hover:text-white">
              Read Digital Delivery Policy →
            </Link>
            <Link href="/terms" className="text-zinc-200 underline underline-offset-4 decoration-zinc-700 hover:text-white">
              Read Terms &amp; Conditions →
            </Link>
          </div>
        </div>
      </div>
    </PublicPolicyShell>
  );
}
