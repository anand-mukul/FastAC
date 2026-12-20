import React from "react";
import Link from "next/link";
import { Mail, Clock, ShieldCheck, LifeBuoy, ArrowRight } from "lucide-react";
import type { Metadata } from "next";
import { PublicPolicyShell, SUPPORT_EMAIL } from "@/components/public/policy-layout";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Contact support",
  description:
    "Contact FastAC digital support for Razorpay payment inquiries, refund requests, account activation help, or technical assistance.",
  path: "/contact",
});

export default function ContactPage() {
  return (
    <PublicPolicyShell
      badgeLabel="Support"
      kickerIcon={<LifeBuoy className="w-3.5 h-3.5" />}
      kickerText="Online Support Desk"
      title="Contact support"
      subtitle="Get help with your account, payments or the Chrome extension."
    >
      <div className="max-w-4xl space-y-8">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Primary Support Email Card */}
          <div className="p-6 rounded-xl bg-card border border-border space-y-4">
            <div className="w-9 h-9 rounded-lg bg-card border border-border flex items-center justify-center text-foreground">
              <Mail className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-foreground">Email support</h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                For payment verification, refund requests, account deletion, or technical help, write directly to our support inbox.
              </p>
            </div>
            <div className="pt-2">
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="inline-flex items-center gap-2 px-3 py-2.5 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-medium transition"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{SUPPORT_EMAIL}</span>
              </a>
            </div>
          </div>

          {/* Support Hours & Portal Card */}
          <div className="p-6 rounded-xl bg-card border border-border space-y-4">
            <div className="w-10 h-10 rounded-xl bg-card border border-border flex items-center justify-center text-success">
              <Clock className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-foreground">Support tickets</h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                All billing, Razorpay webhook recovery, and refund inquiries are reviewed within <strong>24 business hours</strong> (Monday–Saturday).
              </p>
            </div>
            <div className="pt-2 flex flex-wrap items-center gap-3">
              <Link
                href="/dashboard/support"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-card hover:bg-muted border border-border text-foreground text-sm font-semibold transition"
              >
                <span>Open support tickets</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>

        {/* Billing Escalation Tips for Fast Resolution */}
        <div className="p-6 rounded-xl bg-card border border-border space-y-4 text-sm text-foreground leading-relaxed">
          <div className="flex items-center gap-2 text-foreground font-semibold text-sm">
            <ShieldCheck className="w-4 h-4 text-success" />
            <span>What to include with a billing question</span>
          </div>
          <ul className="list-disc pl-5 space-y-1.5 text-muted-foreground">
            <li>Include the email address registered on your FastAC account.</li>
            <li>Attach your Razorpay Order ID (<code className="text-foreground font-mono">order_...</code>) or Payment ID (<code className="text-foreground font-mono">pay_...</code>) visible in your Razorpay receipt or Dashboard Billing page.</li>
            <li>Briefly mention the issue (e.g., pass activation delay, accidental purchase with zero usage, or duplicate charge).</li>
          </ul>
          <div className="pt-2 flex flex-wrap gap-4 text-xs font-mono border-t border-border">
            <Link href="/refund" className="text-foreground underline underline-offset-4 decoration-border hover:text-foreground">
              Read Cancellation &amp; Refund Policy →
            </Link>
            <Link href="/shipping" className="text-foreground underline underline-offset-4 decoration-border hover:text-foreground">
              Read Digital Delivery Policy →
            </Link>
            <Link href="/terms" className="text-foreground underline underline-offset-4 decoration-border hover:text-foreground">
              Read Terms &amp; Conditions →
            </Link>
          </div>
        </div>
      </div>
    </PublicPolicyShell>
  );
}
