import React from "react";
import Link from "next/link";
import { ArrowRight, Download, Mail } from "lucide-react";
import { ExtensionModal } from "@/components/extension-modal";
import { PricingTable } from "@/components/PricingTable";
import { Faq, FaqItem } from "@/components/ui/faq";
import { Button } from "@/components/ui/button";
import { SUPPORT_EMAIL } from "@/components/public/policy-layout";
import { SiteHeader } from "@/components/landing/site-header";
import { WorkspaceMockup } from "@/components/landing/workspace-mockup";
import { BentoArchitecture } from "@/components/landing/bento-architecture";
import { highlightCodeServer } from "@/lib/shiki-highlight";

const CPP_SOLVED = `#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int t;
    if (!(cin >> t)) return 0;
    while (t--) {
        int n;
        cin >> n;
        vector<long long> a(n);
        for (int i = 0; i < n; ++i) cin >> a[i];
        auto [mn, mx] = minmax_element(a.begin(), a.end());
        cout << (*mx - *mn) << '\\n';
    }
    return 0;
}`;

const CPP_STARTER = `#include <iostream>
using namespace std;

int main() {
    // TODO: read test cases and compute max(A) - min(A)
    return 0;
}`;

const JAVA_FILTER = `package com.example.demo.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import java.io.IOException;

@Component
public class JwtAuthFilter extends OncePerRequestFilter {
    @Override
    protected void doFilterInternal(
        HttpServletRequest req,
        HttpServletResponse res,
        FilterChain chain
    ) throws ServletException, IOException {
        String header = req.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ")) {
            SecurityContextHolder.setContext(JwtParser.verify(header.substring(7)));
        }
        chain.doFilter(req, res);
    }
}`;

const JAVA_SECURITY = `package com.example.demo.security;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;

@Configuration
public class SecurityConfig {
    @Bean
    public SecurityFilterChain securityFilterChain(
        HttpSecurity http,
        JwtAuthFilter jwtFilter
    ) throws Exception {
        return http
            .csrf(csrf -> csrf.disable())
            .authorizeHttpRequests(auth -> auth
                .requestMatchers("/api/public/**").permitAll()
                .anyRequest().authenticated())
            .addFilterBefore(jwtFilter, UsernamePasswordAuthenticationFilter.class)
            .build();
    }
}`;

const SQL_SOLVED = `SELECT c.customer_name, o.*
FROM orders o
LEFT JOIN customers c
  ON o.customer_id = c.customer_id
ORDER BY o.order_id;`;

const SQL_STARTER = `-- Write query joining orders and customers
SELECT * FROM orders;`;

const faqItems: FaqItem[] = [
  {
    id: "editors",
    category: "Editors",
    question: "Which CodeChef editors and project workspaces are supported?",
    answer:
      "FastAC integrates directly with CodeChef Practice (Ace and Monaco editors) and Cloud Lab VS Code Web workspaces across C++, Java, Python, SQL, C#, JavaScript/TypeScript, and multi-file fullstack repositories.",
  },
  {
    id: "insertion",
    category: "Safety",
    question: "Why use FastAC editor replacement instead of pasting manually?",
    answer:
      "Pasting directly into Monaco or Ace often triggers auto-closing brackets and stacked indentation offsets. FastAC synchronizes through native editor adapters, preserving package declarations, exact filenames, and line endings.",
  },
  {
    id: "byok",
    category: "BYOK",
    question: "How does Bring Your Own Key (BYOK) work on the AutoPilot Pass?",
    answer:
      "With an active AutoPilot Pass, you can save API keys for OpenAI, Anthropic, Google Gemini, DeepSeek, or OpenRouter in your dashboard settings. Your extension routes requests with your connected key without consuming daily managed solves.",
  },
  {
    id: "billing",
    category: "Billing",
    question: "Are passes recurring subscriptions or one-time purchases?",
    answer:
      "One-time only. Payments are processed in INR via Razorpay and activate immediately without auto-renewal or stored recurring mandates.",
  },
  {
    id: "delivery",
    category: "Delivery",
    question: "How do I receive access after installing or upgrading?",
    answer:
      "The Chrome extension archive downloads directly from fastac.vercel.app. Paid passes unlock on your FastAC account within seconds of Razorpay payment verification.",
  },
];

export default async function LandingPage() {
  const [
    cppSolvedHtml,
    cppStarterHtml,
    javaFilterHtml,
    javaSecurityHtml,
    sqlQueryHtml,
    sqlStarterHtml,
  ] = await Promise.all([
    highlightCodeServer(CPP_SOLVED, "cpp"),
    highlightCodeServer(CPP_STARTER, "cpp"),
    highlightCodeServer(JAVA_FILTER, "java"),
    highlightCodeServer(JAVA_SECURITY, "java"),
    highlightCodeServer(SQL_SOLVED, "sql"),
    highlightCodeServer(SQL_STARTER, "sql"),
  ]);

  return (
    <div className="dark min-h-screen bg-[#09090b] text-zinc-100 antialiased selection:bg-zinc-800 selection:text-zinc-50 flex flex-col">
      <SiteHeader />

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6">
        {/* Hero Section */}
        <section className="pt-16 pb-12 sm:pt-24 sm:pb-16">
          <div className="max-w-3xl space-y-6">
            <a
              href="#workspace"
              className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/60 px-3 py-1 text-xs text-zinc-300 hover:border-zinc-700 hover:text-white transition-colors"
            >
              <span>Chrome Extension &middot; CodeChef Practice &amp; Cloud Labs</span>
              <ArrowRight className="w-3 h-3 text-zinc-400" />
            </a>

            <h1 className="text-4xl sm:text-5xl lg:text-[3.5rem] font-semibold tracking-[-0.03em] text-zinc-50 leading-[1.08]">
              CodeChef problem solving, integrated into the editor.
            </h1>

            <p className="text-base sm:text-lg text-zinc-400 max-w-2xl leading-relaxed">
              FastAC inspects active problem statements, relational schemas, and multi-file VS Code Web directories directly inside your tab—producing target-aligned code ready for 1-click insertion or edited-only ZIP export.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <ExtensionModal
                triggerClassName="h-10 px-5 rounded-md bg-zinc-50 hover:bg-white text-zinc-950 text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <Download className="w-4 h-4" />
                  Install Chrome Extension
                </span>
              </ExtensionModal>

              <a href="#passes">
                <Button
                  variant="outline"
                  className="h-10 px-5 rounded-md border-zinc-800 bg-zinc-900/60 hover:bg-zinc-900 text-zinc-200 text-xs sm:text-sm font-medium cursor-pointer"
                >
                  View Sprint Passes
                </Button>
              </a>
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-zinc-500">
              <span>Ace, Monaco &amp; VS Code Web</span>
              <span className="text-zinc-700">&middot;</span>
              <span>C++, Java, Python, SQL, C#, JS/TS</span>
              <span className="text-zinc-700">&middot;</span>
              <span>One-time INR passes, zero auto-renewal</span>
            </div>
          </div>
        </section>

        {/* Interactive 3-Pane Product Mockup */}
        <section id="workspace" className="pb-20 border-b border-zinc-800/80">
          <WorkspaceMockup
            snippets={{
              cppSolvedHtml,
              cppStarterHtml,
              javaFilterHtml,
              javaSecurityHtml,
              sqlQueryHtml,
              sqlStarterHtml,
            }}
          />
        </section>

        {/* Architecture Bento Grid */}
        <section id="architecture" className="py-20 border-b border-zinc-800/80 space-y-10">
          <div className="max-w-2xl space-y-2.5">
            <div className="text-xs font-mono text-zinc-500">
              How FastAC works
            </div>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50">
              Built for real IDE and lab edge cases
            </h2>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Every part of the extension pipeline—file discovery, entrypoint alignment, full-buffer clipboard capture, and ZIP export—mirrors what evaluators actually check.
            </p>
          </div>

          <BentoArchitecture />
        </section>

        {/* Passes & Pricing */}
        <section id="passes" className="py-20 border-b border-zinc-800/80 space-y-10">
          <div className="max-w-2xl space-y-2.5">
            <div className="text-xs font-mono text-zinc-500">
              Pricing &middot; Powered by Razorpay India
            </div>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50">
              Fixed-window digital passes
            </h2>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Use the Free Tier continuously or activate a short sprint pass when solving timed coursework or multi-file labs. All purchases are one-time in INR with zero automatic renewal.
            </p>
          </div>

          <PricingTable />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 text-xs text-zinc-500">
            <p>
              Digital access activates immediately after payment verification. Read our{" "}
              <Link
                href="/shipping"
                className="text-zinc-300 underline underline-offset-4 decoration-zinc-700 hover:text-white"
              >
                Delivery Policy
              </Link>{" "}
              and{" "}
              <Link
                href="/refund"
                className="text-zinc-300 underline underline-offset-4 decoration-zinc-700 hover:text-white"
              >
                Refund Policy
              </Link>
              .
            </p>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="text-zinc-300 hover:text-white inline-flex items-center gap-1.5 font-mono shrink-0"
            >
              <Mail className="w-3.5 h-3.5" />
              {SUPPORT_EMAIL}
            </a>
          </div>
        </section>

        {/* Questions / FAQ */}
        <section id="faq" className="py-20 space-y-6">
          <div className="max-w-xl space-y-2">
            <div className="text-xs font-mono text-zinc-500">
              Questions
            </div>
            <h2 className="text-2xl font-semibold tracking-tight text-zinc-50">
              Technical &amp; billing details
            </h2>
          </div>

          <div className="max-w-3xl">
            <Faq items={faqItems} defaultOpenId="editors" />
          </div>
        </section>
      </main>

      {/* Structured Footer */}
      <footer className="border-t border-zinc-800/80 py-10 px-4 sm:px-6 text-xs text-zinc-500">
        <div className="max-w-6xl mx-auto grid grid-cols-1 md:grid-cols-4 gap-8 pb-8 border-b border-zinc-800/80">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-zinc-200 font-medium">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-zinc-800 bg-zinc-900 font-mono text-[10px]">
                F
              </span>
              FastAC
            </div>
            <p className="text-zinc-500 leading-relaxed">
              Chrome companion for CodeChef Practice and Cloud Lab workspaces.
            </p>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="inline-block font-mono text-zinc-300 hover:text-white transition-colors"
            >
              {SUPPORT_EMAIL}
            </a>
          </div>

          <div className="space-y-2">
            <div className="text-zinc-300 font-medium">Product</div>
            <ul className="space-y-1.5">
              <li>
                <a href="#workspace" className="hover:text-zinc-200 transition-colors">
                  Workspace Preview
                </a>
              </li>
              <li>
                <a href="#architecture" className="hover:text-zinc-200 transition-colors">
                  Architecture
                </a>
              </li>
              <li>
                <Link href="/pricing" className="hover:text-zinc-200 transition-colors">
                  Pricing
                </Link>
              </li>
              <li>
                <Link href="/dashboard" className="hover:text-zinc-200 transition-colors">
                  Dashboard
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <div className="text-zinc-300 font-medium">Policies</div>
            <ul className="space-y-1.5">
              <li>
                <Link href="/privacy" className="hover:text-zinc-200 transition-colors">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link href="/terms" className="hover:text-zinc-200 transition-colors">
                  Terms &amp; Conditions
                </Link>
              </li>
              <li>
                <Link href="/refund" className="hover:text-zinc-200 transition-colors">
                  Refund &amp; Cancellation
                </Link>
              </li>
              <li>
                <Link href="/shipping" className="hover:text-zinc-200 transition-colors">
                  Digital Delivery
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <div className="text-zinc-300 font-medium">Support</div>
            <ul className="space-y-1.5">
              <li>
                <Link href="/contact" className="hover:text-zinc-200 transition-colors">
                  Contact Us
                </Link>
              </li>
              <li>
                <Link href="/dashboard/support" className="hover:text-zinc-200 transition-colors">
                  Support Tickets
                </Link>
              </li>
              <li>
                <Link href="/dashboard/devices" className="hover:text-zinc-200 transition-colors">
                  Device Sessions
                </Link>
              </li>
              <li>
                <Link href="/login" className="hover:text-zinc-200 transition-colors">
                  Sign in
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="max-w-6xl mx-auto pt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <span>&copy; {new Date().getFullYear()} FastAC. All rights reserved.</span>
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
