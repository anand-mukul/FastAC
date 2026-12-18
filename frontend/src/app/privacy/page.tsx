import React from "react";
import Link from "next/link";
import { ShieldCheck, Lock, Eye } from "lucide-react";
import type { Metadata } from "next";
import { PublicPolicyShell, SUPPORT_EMAIL } from "@/components/public/policy-layout";

export const metadata: Metadata = {
  title: "Privacy Policy — FastAC",
  description:
    "Official FastAC Privacy Policy. Learn how we handle account metadata, browser extension permissions, BYOK encryption, and Razorpay checkout security.",
};

const sections = [
  { id: "sec-1", title: "01. Introduction & Scope" },
  { id: "sec-2", title: "02. Information We Collect" },
  { id: "sec-3", title: "03. Extension Permissions & Safety" },
  { id: "sec-4", title: "04. Bring Your Own Key (BYOK)" },
  { id: "sec-5", title: "05. Data Retention & Deletion" },
  { id: "sec-6", title: "06. Security & Encryption" },
  { id: "sec-7", title: "07. Privacy Inquiries & Contact" },
];

export default function PrivacyPolicyPage() {
  const lastUpdated = "December 18, 2026";

  return (
    <PublicPolicyShell
      badgeLabel="Privacy"
      kickerIcon={<ShieldCheck className="w-3.5 h-3.5" />}
      kickerText="Developer Privacy Guarantee"
      title="FastAC Privacy Policy"
      subtitle={`Last Updated: ${lastUpdated} • Applicable to https://fastac.vercel.app & Chromium Extension`}
      sections={sections}
      highlights={
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-zinc-900/45 border border-zinc-800/80 space-y-1.5">
            <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
              <Lock className="w-4 h-4" />
              <span>Zero Source Persistence</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              We do not store your proprietary source code or editor buffers persistently on server disks or use them for model training.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-zinc-900/45 border border-zinc-800/80 space-y-1.5">
            <div className="flex items-center gap-2 text-zinc-200 text-xs font-medium">
              <Eye className="w-4 h-4" />
              <span>Client-Side BYOK</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              Personal OpenAI, Claude, Gemini, DeepSeek, and OpenRouter keys are encrypted locally using Web Crypto AES-GCM.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-zinc-900/45 border border-zinc-800/80 space-y-1.5">
            <div className="flex items-center gap-2 text-zinc-200 text-xs font-medium">
              <ShieldCheck className="w-4 h-4" />
              <span>Razorpay 256-bit SSL</span>
            </div>
            <p className="text-[11px] text-zinc-400 leading-relaxed">
              All digital pass checkouts are processed directly by Razorpay. FastAC never collects or stores card or UPI PIN credentials.
            </p>
          </div>
        </div>
      }
    >
      <section id="sec-1" className="space-y-3 scroll-mt-24">
        <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <span className="text-zinc-500 font-mono text-xs tabular-nums">01.</span>
          Introduction &amp; Scope
        </h2>
        <p>
          FastAC (&quot;FastAC&quot;, &quot;we&quot;, &quot;our&quot;, or &quot;us&quot;) provides an autonomous in-editor engineering companion, Chromium browser extension, and digital web portal accessible at <span className="text-zinc-100 font-mono">https://fastac.vercel.app</span> to assist developers with algorithm synthesis, multi-file workspace reasoning, and editor code integration.
        </p>
        <p>
          This Privacy Policy describes how personal, device, and payment-audit metadata are collected, processed, and protected across our web application and browser extension.
        </p>
      </section>

      <section id="sec-2" className="space-y-3 scroll-mt-24">
        <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <span className="text-zinc-500 font-mono text-xs tabular-nums">02.</span>
          Information We Collect
        </h2>
        <p>We strictly apply data minimization principles:</p>
        <ul className="list-disc pl-5 space-y-1.5 text-zinc-300">
          <li>
            <strong className="text-white">Account Information:</strong> When registering an account, we store your display name, email address, securely hashed password (Argon2id), and authentication method (email or Google sign-in).
          </li>
          <li>
            <strong className="text-white">Device Licensing Metadata:</strong> To enforce plan device limits (1 device on Free Tier / Core Pass; 3 devices on AutoPilot Pass), we store an installation identifier, browser/OS family metadata, extension version, and last active timestamp.
          </li>
          <li>
            <strong className="text-white">Payment Audit Metadata:</strong> When purchasing a pass via Razorpay, we record order IDs, payment IDs, coupon codes, pass tier, currency, amount, and verification timestamps for billing history and refund support. We NEVER collect, process, or store card numbers, CVVs, netbanking logins, or UPI credentials.
          </li>
          <li>
            <strong className="text-white">Transient AI Context Processing:</strong> Problem statements and workspace snippets submitted for synthesis are processed transiently in memory over TLS and ephemeral session cache (short-TTL memory cleared immediately upon completion or expiry).
          </li>
        </ul>
      </section>

      <section id="sec-3" className="space-y-3 scroll-mt-24">
        <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <span className="text-zinc-500 font-mono text-xs tabular-nums">03.</span>
          Browser Extension Permissions &amp; Safety
        </h2>
        <p>
          The FastAC Manifest V3 Chromium extension requests only essential permissions required to interact with supported coding environments:
        </p>
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/45 p-4 space-y-2">
          <div className="flex items-center justify-between gap-4">
            <span className="font-mono text-zinc-200">activeTab &amp; sidePanel</span>
            <span className="text-zinc-400 text-[11px] text-right">Read active problem descriptions and render companion UI</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="font-mono text-zinc-200">storage</span>
            <span className="text-zinc-400 text-[11px] text-right">Persist local session tokens, preferences, and encrypted BYOK vault</span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="font-mono text-zinc-200">clipboardRead &amp; clipboardWrite</span>
            <span className="text-zinc-400 text-[11px] text-right">Sanitized editor copy/paste actions on explicit user request</span>
          </div>
        </div>
        <p>
          Host permissions are strictly scoped to <span className="font-mono text-zinc-200">codechef.com</span> workspaces, our web portal (<span className="font-mono text-zinc-200">fastac.vercel.app</span>), and our API service (<span className="font-mono text-zinc-200">fastac.onrender.com</span>). FastAC does not track general web browsing or unrelated sites.
        </p>
      </section>

      <section id="sec-4" className="space-y-3 scroll-mt-24">
        <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <span className="text-zinc-500 font-mono text-xs tabular-nums">04.</span>
          Bring Your Own Key (BYOK) Data Handling
        </h2>
        <p>
          AutoPilot Pass subscribers who supply personal AI provider keys (OpenAI, Anthropic, Google Gemini, DeepSeek, or OpenRouter) retain full local control. Keys are stored in Chrome extension storage encrypted with Web Crypto AES-GCM and are only relayed over TLS during active generation requests, never logged or saved on backend databases.
        </p>
      </section>

      <section id="sec-5" className="space-y-3 scroll-mt-24">
        <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <span className="text-zinc-500 font-mono text-xs tabular-nums">05.</span>
          Data Retention &amp; Deletion
        </h2>
        <p>
          You may request full account deletion or data export at any time by emailing{" "}
          <a href={`mailto:${SUPPORT_EMAIL}`} className="text-zinc-200 underline underline-offset-4 decoration-zinc-700 hover:text-white font-mono">
            {SUPPORT_EMAIL}
          </a>{" "}
          from your registered email address. Account profiles, active sessions, and linked device records are permanently deleted within 48 business hours (excluding statutory transaction audit entries required by payment regulations).
        </p>
      </section>

      <section id="sec-6" className="space-y-3 scroll-mt-24">
        <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <span className="text-zinc-500 font-mono text-xs tabular-nums">06.</span>
          Security &amp; Encryption
        </h2>
        <p>
          All web and extension communications run over HTTPS/TLS with HttpOnly SameSite authentication cookies, CSRF origin verification, strict Content Security Policy (CSP) headers, scoped rate limiting, and HMAC SHA-256 verification for every Razorpay transaction and webhook event.
        </p>
      </section>

      <section id="sec-7" className="space-y-3 scroll-mt-24">
        <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2 border-b border-zinc-800/80 pb-2">
          <span className="text-zinc-500 font-mono text-xs tabular-nums">07.</span>
          Privacy Inquiries &amp; Digital Contact
        </h2>
        <p>
          For privacy questions, compliance verification, or data deletion requests, reach our support desk electronically:
        </p>
        <div className="p-4 rounded-xl bg-zinc-900/70 border border-zinc-800 font-mono text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <a href={`mailto:${SUPPORT_EMAIL}`} className="text-zinc-100 underline underline-offset-4 decoration-zinc-600 hover:text-white">
            {SUPPORT_EMAIL}
          </a>
          <Link href="/contact" className="text-zinc-400 hover:text-white transition">
            Open Contact Center →
          </Link>
        </div>
      </section>
    </PublicPolicyShell>
  );
}
