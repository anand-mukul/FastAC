import React from "react";
import Link from "next/link";
import { RotateCcw, CheckCircle2, Clock, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { PublicPolicyShell, SUPPORT_EMAIL } from "@/components/public/policy-layout";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Cancellation & Refund Policy",
  description:
    "Official FastAC Cancellation & Refund Policy. Clear one-time pass terms, 24-hour unused pass refund protection, and 5-7 business day Razorpay settlement.",
  path: "/refund",
});

const sections = [
  { id: "sec-1", title: "01. Pass Model Overview" },
  { id: "sec-2", title: "02. Cancellation Policy" },
  { id: "sec-3", title: "03. Refund Eligibility" },
  { id: "sec-4", title: "04. Non-Refundable Cases" },
  { id: "sec-5", title: "05. Refund Request & Timeline" },
];

export default function RefundPage() {
  const lastUpdated = "December 18, 2026";

  return (
    <PublicPolicyShell
      badgeLabel="Refunds"
      kickerIcon={<RotateCcw className="w-3.5 h-3.5" />}
      kickerColorClass="text-success"
      kickerText="Customer-First Refund Protection"
      title="Cancellation &amp; Refund Policy"
      subtitle={`Last Updated: ${lastUpdated} • Transparent Digital Pass Billing Policy`}
      sections={sections}
      highlights={
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-card border border-border space-y-1.5">
            <div className="flex items-center gap-2 text-success text-sm font-semibold">
              <CheckCircle2 className="w-4 h-4" />
              <span>Zero Auto-Debits</span>
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Every pass is a one-time payment. Your card or UPI handle is never enrolled in recurring auto-renewals.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-card border border-border space-y-1.5">
            <div className="flex items-center gap-2 text-foreground text-sm font-medium">
              <Clock className="w-4 h-4" />
              <span>24-Hour Request Window</span>
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Full refunds are honored within 24 hours for unactivated webhook errors or unused passes with 0 solves consumed.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-card border border-border space-y-1.5">
            <div className="flex items-center gap-2 text-foreground text-sm font-medium">
              <ShieldCheck className="w-4 h-4" />
              <span>5–7 Business Day Credit</span>
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed">
              Approved refunds are processed immediately via Razorpay and credit back to the original source in 5–7 business days.
            </p>
          </div>
        </div>
      }
    >
      <section id="sec-1" className="space-y-3 scroll-mt-24">
        <h2 className="text-xl font-semibold text-foreground tracking-tight flex items-center gap-2 border-b border-border pb-2">
          <span className="text-muted-foreground font-mono text-xs tabular-nums">01.</span>
          Sprint Pass Billing Overview
        </h2>
        <p>
          FastAC offers transparent, fixed-duration <strong>Sprint Passes</strong> priced clearly in Indian Rupees (INR / ₹):
        </p>
        <ul className="list-disc pl-5 space-y-1 text-foreground">
          <li><strong>Core Pass (₹21):</strong> 24 hours of instant digital access.</li>
          <li><strong>AutoPilot Pass (₹61):</strong> 7 days (168 hours) of full digital access including BYOK &amp; Multi-File Orchestration.</li>
        </ul>
        <p>
          Because purchases are single one-time transactions rather than auto-renewing subscriptions, there are no hidden renewals or cancellation fees.
        </p>
      </section>

      <section id="sec-2" className="space-y-3 scroll-mt-24">
        <h2 className="text-xl font-semibold text-foreground tracking-tight flex items-center gap-2 border-b border-border pb-2">
          <span className="text-muted-foreground font-mono text-xs tabular-nums">02.</span>
          Cancellation Policy
        </h2>
        <p>
          No advance cancellation is required to prevent future billing—your pass automatically expires at the end of its 24-hour or 7-day window and your account returns safely to the Free Tier.
        </p>
        <p>
          You can also end an active pass anytime inside{" "}
          <Link href="/dashboard/subscription" className="text-foreground underline underline-offset-4 decoration-border hover:text-foreground">
            Dashboard Subscription Settings
          </Link>{" "}
          or unlink devices directly from Device Management.
        </p>
      </section>

      <section id="sec-3" className="space-y-3 scroll-mt-24">
        <h2 className="text-xl font-semibold text-foreground tracking-tight flex items-center gap-2 border-b border-border pb-2">
          <span className="text-muted-foreground font-mono text-xs tabular-nums">03.</span>
          Refund Eligibility
        </h2>
        <p>We issue 100% refunds in the following verified cases:</p>
        <ul className="list-disc pl-5 space-y-1.5 text-foreground">
          <li>
            <strong className="text-foreground">Payment Debit Without Activation / Duplicate Charge:</strong> If an amount was debited via Razorpay and your pass failed to activate, or a duplicate transaction occurred for the same pass, we immediately activate your pass or refund the duplicate/unfulfilled charge in full.
          </li>
          <li>
            <strong className="text-foreground">Accidental Purchase With Zero Usage:</strong> If purchased mistakenly and <strong>0 AI solves</strong> have been consumed, a full refund may be requested within 24 hours of payment.
          </li>
          <li>
            <strong className="text-foreground">Extended Service Outage:</strong> If a verified FastAC backend outage disrupts availability for over 4 consecutive hours during your active pass period, you qualify for a full refund or pass extension.
          </li>
        </ul>
      </section>

      <section id="sec-4" className="space-y-3 scroll-mt-24">
        <h2 className="text-xl font-semibold text-foreground tracking-tight flex items-center gap-2 border-b border-border pb-2">
          <span className="text-muted-foreground font-mono text-xs tabular-nums">04.</span>
          Non-Refundable Cases
        </h2>
        <ul className="list-disc pl-5 space-y-1.5 text-foreground">
          <li>Passes whose 24-hour or 7-day validity window has already elapsed after active usage.</li>
          <li>Accounts that have already consumed multiple paid AI generation or optimization requests under the active pass.</li>
          <li>Accounts terminated for Terms of Service violations (abuse, scraping, reverse engineering).</li>
        </ul>
      </section>

      <section id="sec-5" className="space-y-3 scroll-mt-24">
        <h2 className="text-xl font-semibold text-foreground tracking-tight flex items-center gap-2 border-b border-border pb-2">
          <span className="text-muted-foreground font-mono text-xs tabular-nums">05.</span>
          How to Request a Refund &amp; Settlement Timeline
        </h2>
        <p>Email our support desk with your Razorpay transaction details:</p>
        <div className="p-4 rounded-xl bg-card border border-border space-y-2 font-mono text-sm text-foreground">
          <div>
            <strong>Support Email:</strong>{" "}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="text-foreground underline underline-offset-4 decoration-border hover:text-foreground">
              {SUPPORT_EMAIL}
            </a>
          </div>
          <div>
            <strong>Subject:</strong> Refund Request - [Your Account Email]
          </div>
          <div>
            <strong>Include:</strong> Razorpay Order ID (<span className="text-muted-foreground">order_...</span>) or Payment ID (<span className="text-muted-foreground">pay_...</span>), payment date, and issue summary.
          </div>
        </div>
        <p>
          All refund requests are reviewed within <strong>24 business hours</strong>. Once approved through Razorpay, refunds credit back to the original UPI account, card, or bank within <strong>5–7 business days</strong> depending on bank settlement timelines.
        </p>
      </section>
    </PublicPolicyShell>
  );
}
