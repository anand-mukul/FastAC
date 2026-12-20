import React from "react";
import Link from "next/link";
import { SiteHeader } from "@/components/landing/site-header";
import { SiteFooter } from "./site-footer";
export { SUPPORT_EMAIL } from "./site-footer";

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
    <div className="public-page">
      <SiteHeader />

      {/* Main Editorial Column */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-12 pb-20">
        <div className="border-b border-border pb-8 mb-10">
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground mb-3">
            <Link href="/" className="hover:text-primary transition-colors">Home</Link>
            <span aria-hidden="true">/</span>
            <span>{badgeLabel}</span>
            {kickerText && (
              <>
                <span aria-hidden="true">/</span>
                <span>{kickerText}</span>
              </>
            )}
          </nav>
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-foreground mb-3">
            {title}
          </h1>
          <p className="text-sm sm:text-base text-muted-foreground max-w-2xl leading-relaxed">
            {subtitle}
          </p>
        </div>

        <div className={sections && sections.length > 0 ? "grid lg:grid-cols-[200px_minmax(0,1fr)] gap-10" : "max-w-3xl"}>
          {sections && sections.length > 0 && (
            <aside className="hidden lg:block">
              <div className="sticky top-24 space-y-2.5">
                <p className="text-sm font-medium text-muted-foreground">
                  Contents
                </p>
                <nav className="flex flex-col border-l border-border">
                  {sections.map((section) => (
                    <a
                      key={section.id}
                      href={`#${section.id}`}
                      className="pl-3 py-1.5 text-sm text-muted-foreground hover:text-foreground border-l border-transparent hover:border-border -ml-px transition-colors"
                    >
                      {section.label || section.title}
                    </a>
                  ))}
                </nav>
              </div>
            </aside>
          )}

          <div className="min-w-0">
            <article className="space-y-8 text-base text-foreground leading-relaxed">
              {children}
            </article>

          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
