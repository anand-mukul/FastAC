import React from "react";
import Link from "next/link";
import { ArrowLeft, Mail } from "lucide-react";

export const SUPPORT_EMAIL = "mukulanand.dev@gmail.com";

export interface PolicyHighlight {
  icon: React.ReactNode;
  title: string;
  description: string;
}

export interface PolicySectionLink {
  id: string;
  label?: string;
  title?: string;
}

interface PublicPolicyShellProps {
  badgeLabel: string;
  kickerIcon?: React.ReactNode;
  kickerText?: string;
  kickerColorClass?: string;
  title: string;
  subtitle: string;
  highlights?: React.ReactNode | PolicyHighlight[];
  sections?: PolicySectionLink[];
  children: React.ReactNode;
}

export function PublicPolicyShell({
  badgeLabel,
  kickerText,
  title,
  subtitle,
  sections,
  children,
}: PublicPolicyShellProps) {
  return (
    <div className="dark min-h-screen bg-[#09090b] text-zinc-100 antialiased selection:bg-zinc-800 selection:text-zinc-50 flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-40 h-14 border-b border-zinc-800/80 bg-[#09090b]/90 backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-full flex items-center justify-between gap-4">
          <div className="flex items-center gap-6 min-w-0">
            <Link href="/" className="flex items-center gap-2 shrink-0 group">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded border border-zinc-800 bg-zinc-900 font-mono text-[11px] font-semibold text-zinc-100 group-hover:border-zinc-700 transition-colors">
                F
              </span>
              <span className="font-semibold tracking-tight text-sm text-zinc-100">
                FastAC
              </span>
            </Link>

            <nav className="hidden md:flex items-center gap-5 text-xs text-zinc-400">
              <Link href="/pricing" className="hover:text-zinc-100 transition-colors">
                Pricing
              </Link>
              <Link href="/privacy" className="hover:text-zinc-100 transition-colors">
                Privacy
              </Link>
              <Link href="/terms" className="hover:text-zinc-100 transition-colors">
                Terms
              </Link>
              <Link href="/refund" className="hover:text-zinc-100 transition-colors">
                Refunds
              </Link>
              <Link href="/shipping" className="hover:text-zinc-100 transition-colors">
                Delivery
              </Link>
              <Link href="/contact" className="hover:text-zinc-100 transition-colors">
                Contact
              </Link>
            </nav>
          </div>

          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-100 transition-colors shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back home</span>
          </Link>
        </div>
      </header>

      {/* Main Editorial Column */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-12 pb-20">
        <div className="border-b border-zinc-800/80 pb-8 mb-10">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-zinc-500 mb-3">
            <span>{badgeLabel}</span>
            {kickerText && (
              <>
                <span aria-hidden="true">/</span>
                <span>{kickerText}</span>
              </>
            )}
          </div>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-zinc-50 mb-3">
            {title}
          </h1>
          <p className="text-sm sm:text-base text-zinc-400 max-w-2xl leading-relaxed">
            {subtitle}
          </p>
        </div>

        <div className={sections && sections.length > 0 ? "grid lg:grid-cols-[200px_minmax(0,1fr)] gap-10" : "max-w-3xl"}>
          {sections && sections.length > 0 && (
            <aside className="hidden lg:block">
              <div className="sticky top-24 space-y-2.5">
                <p className="text-xs font-medium text-zinc-500">
                  Contents
                </p>
                <nav className="flex flex-col border-l border-zinc-800/80">
                  {sections.map((section) => (
                    <a
                      key={section.id}
                      href={`#${section.id}`}
                      className="pl-3 py-1.5 text-xs text-zinc-400 hover:text-zinc-100 border-l border-transparent hover:border-zinc-400 -ml-px transition-colors"
                    >
                      {section.label || section.title}
                    </a>
                  ))}
                </nav>
              </div>
            </aside>
          )}

          <div className="min-w-0">
            <article className="space-y-8 text-sm text-zinc-300 leading-relaxed">
              {children}
            </article>

            {/* Clean Support Block */}
            <div className="mt-12 pt-6 border-t border-zinc-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-zinc-400">
              <div className="flex items-center gap-2">
                <Mail className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <span>
                  Questions about this policy? Email{" "}
                  <a
                    href={`mailto:${SUPPORT_EMAIL}`}
                    className="text-zinc-100 underline underline-offset-4 decoration-zinc-700 hover:decoration-zinc-400"
                  >
                    {SUPPORT_EMAIL}
                  </a>
                </span>
              </div>
              <Link
                href="/contact"
                className="text-zinc-300 hover:text-zinc-50 underline underline-offset-4 decoration-zinc-700 hover:decoration-zinc-400 shrink-0"
              >
                Support directory
              </Link>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-zinc-800/80 py-8 px-4 sm:px-6 text-xs text-zinc-500">
        <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-zinc-300 font-medium">FastAC</span>
            <span>&copy; {new Date().getFullYear()}</span>
            <span>&middot;</span>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="hover:text-zinc-200 transition-colors"
            >
              {SUPPORT_EMAIL}
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/pricing" className="hover:text-zinc-200 transition-colors">
              Pricing
            </Link>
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
