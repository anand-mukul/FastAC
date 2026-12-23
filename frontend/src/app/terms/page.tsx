import React from "react";
import Link from "next/link";
import { Scale, CheckCircle2, AlertCircle } from "lucide-react";
import type { Metadata } from "next";
import { PolicyContact, PublicPolicyShell } from "@/components/public/policy-layout";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Terms of Service",
  description:
    "Official FastAC Terms & Conditions covering digital pass licensing, transparent INR pricing, intellectual property ownership, and fair use.",
  path: "/terms",
});

const sections = [
  { id: "sec-1", title: "01. Acceptance of Terms" },
  { id: "sec-2", title: "02. Digital Service & Quotas" },
  { id: "sec-3", title: "03. Sprint Passes & Payment Terms" },
  { id: "sec-4", title: "04. Acceptable Use & Conduct" },
  { id: "sec-5", title: "05. Intellectual Property" },
  { id: "sec-6", title: "06. Liability & Service Availability" },
  { id: "sec-7", title: "07. Amendments & Contact" },
];

export default function TermsPage() {
  const lastUpdated = "December 18, 2026";

  return (
    <PublicPolicyShell
      badgeLabel="Terms"
      kickerIcon={<Scale className="w-3.5 h-3.5" />}
      kickerText="Developer Terms of Agreement"
      title="Terms of Service &amp; Conditions"
      subtitle={`Last Updated: ${lastUpdated} • Applicable to Web Portal & Chromium Extension`}
      sections={sections}
      highlights={
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-card border border-border space-y-1.5">
            <div className="flex items-center gap-2 text-success text-sm font-semibold">
              <CheckCircle2 className="w-4 h-4" />
              <span>100% Ownership of Your Code</span>
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed">
              You retain full intellectual property ownership over all code, implementations, and project outputs produced while using FastAC.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-card border border-border space-y-1.5">
            <div className="flex items-center gap-2 text-warning text-sm font-semibold">
              <AlertCircle className="w-4 h-4" />
              <span>One-Time Sprint Passes</span>
            </div>
            <p className="text-sm text-muted-foreground leading-relaxed">
              All paid tiers activate instantly after Razorpay confirmation for fixed durations with zero recurring card auto-debits.
            </p>
          </div>
        </div>
      }
    >
      <section id="sec-1" className="space-y-3 scroll-mt-24">
        <h2 className="text-xl font-semibold text-foreground tracking-tight flex items-center gap-2 border-b border-border pb-2">
          <span className="text-muted-foreground font-mono text-xs tabular-nums">01.</span>
          Acceptance of Terms
        </h2>
        <p>
          By creating an account on <span className="font-mono text-foreground">https://fastac.vercel.app</span>, installing the FastAC browser extension, or purchasing a digital Sprint Pass, you agree to comply with these Terms of Service &amp; Conditions along with our{" "}
          <Link href="/privacy" className="text-foreground underline underline-offset-4 decoration-border hover:text-foreground">Privacy Policy</Link>,{" "}
          <Link href="/refund" className="text-foreground underline underline-offset-4 decoration-border hover:text-foreground">Cancellation &amp; Refund Policy</Link>, and{" "}
          <Link href="/shipping" className="text-foreground underline underline-offset-4 decoration-border hover:text-foreground">Delivery Policy</Link>.
        </p>
      </section>

      <section id="sec-2" className="space-y-3 scroll-mt-24">
        <h2 className="text-xl font-semibold text-foreground tracking-tight flex items-center gap-2 border-b border-border pb-2">
          <span className="text-muted-foreground font-mono text-xs tabular-nums">02.</span>
          Digital Platform Description &amp; Plan Quotas
        </h2>
        <p>
          FastAC grants you a limited, non-exclusive, non-transferable, revocable digital license for individual software engineering and learning workflows strictly within active plan limits:
        </p>
        <ul className="list-disc pl-5 space-y-1.5 text-foreground">
          <li><strong>Free Tier (₹0):</strong> 3 managed AI requests per IST day, 1 registered Chromium device.</li>
          <li><strong>Core Pass (₹21):</strong> 25 managed AI requests per 24-hour pass, 1 registered browser device, 24-hour digital validity window.</li>
          <li><strong>AutoPilot Pass (₹61):</strong> 200 managed AI requests per 7-day (168-hour) pass, up to 3 registered devices, multi-file workspace support.</li>
          <li>Free limits reset at midnight IST. Core and AutoPilot allowances apply to the active pass window. Each successful managed AI step counts as a request. Optional boost credit packs, when offered, require an active Core or AutoPilot pass to purchase and use, are consumed only after regular pass quota reaches zero, and pause automatically when your pass ends until you activate another paid pass.</li>
          <li>One AI request can run at a time. New extension installations require email approval. You can replace one installation per 24 hours. Repeated attempts to exceed these limits may pause AI access and device registration for two hours. Contact support if you need help.</li>
        </ul>
      </section>

      <section id="sec-3" className="space-y-3 scroll-mt-24">
        <h2 className="text-xl font-semibold text-foreground tracking-tight flex items-center gap-2 border-b border-border pb-2">
          <span className="text-muted-foreground font-mono text-xs tabular-nums">03.</span>
          Sprint Passes &amp; Payment Terms
        </h2>
        <ul className="list-disc pl-5 space-y-1.5 text-foreground">
          <li>All paid Sprint Passes are fixed-term digital access passes (24 hours for Core Pass; 7 days for AutoPilot Pass) activated electronically upon payment confirmation.</li>
          <li>FastAC does <strong>not</strong> create standing recurring mandates or automatically debit your payment method upon expiry.</li>
          <li>Payments are processed securely via Razorpay in Indian Rupees (INR / ₹) via UPI, Credit/Debit Cards, NetBanking, or supported Wallets inclusive of applicable taxes.</li>
          <li>Upon expiration, accounts automatically revert cleanly to the Free Tier with zero cancellation penalties.</li>
        </ul>
      </section>

      <section id="sec-4" className="space-y-3 scroll-mt-24">
        <h2 className="text-xl font-semibold text-foreground tracking-tight flex items-center gap-2 border-b border-border pb-2">
          <span className="text-muted-foreground font-mono text-xs tabular-nums">04.</span>
          Acceptable Use &amp; Conduct
        </h2>
        <p>When using FastAC, you agree not to:</p>
        <ul className="list-disc pl-5 space-y-1.5 text-foreground">
          <li>Reverse-engineer, decompile, resell, or redistribute platform APIs, extension packages, or verification harnesses.</li>
          <li>Share authentication credentials, session tokens, or device slots to circumvent plan limits.</li>
          <li>Launch automated scraping, bot floods, or abusive traffic against backend endpoints.</li>
          <li>Use the software in violation of third-party evaluation rules, academic policies, or contest honor codes where automated assistance is prohibited.</li>
        </ul>
      </section>

      <section id="sec-5" className="space-y-3 scroll-mt-24">
        <h2 className="text-xl font-semibold text-foreground tracking-tight flex items-center gap-2 border-b border-border pb-2">
          <span className="text-muted-foreground font-mono text-xs tabular-nums">05.</span>
          Intellectual Property
        </h2>
        <p>
          The FastAC brand, user interface, orchestrator engine, and extension software remain the intellectual property of FastAC. You retain 100% ownership over all user-authored prompts and AI-synthesized source code generated for your projects.
        </p>
      </section>

      <section id="sec-6" className="space-y-3 scroll-mt-24">
        <h2 className="text-xl font-semibold text-foreground tracking-tight flex items-center gap-2 border-b border-border pb-2">
          <span className="text-muted-foreground font-mono text-xs tabular-nums">06.</span>
          Service Warranty &amp; Limitation of Liability
        </h2>
        <p>
          FastAC is provided digitally on an &quot;as is&quot; and &quot;as available&quot; basis. While AST verification harnesses check syntax and structure, developers remain responsible for reviewing generated code prior to submission or deployment. Total aggregate liability for any claim arising out of platform use is strictly limited to the amount paid by you for the active Sprint Pass transaction in question.
        </p>
      </section>

      <section id="sec-7" className="space-y-3 scroll-mt-24">
        <h2 className="text-xl font-semibold text-foreground tracking-tight flex items-center gap-2 border-b border-border pb-2">
          <span className="text-muted-foreground font-mono text-xs tabular-nums">07.</span>
          Updates &amp; Contact Information
        </h2>
        <p>
          We may update these Terms from time to time; updated versions take effect immediately upon publication on this page. For legal notices, billing questions, or compliance requests, contact our support team.
        </p>
        <PolicyContact />
      </section>
    </PublicPolicyShell>
  );
}
