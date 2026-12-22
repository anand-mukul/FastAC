import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { SiteHeader } from "@/components/landing/site-header";
import { SiteFooter, SUPPORT_EMAIL } from "./site-footer";
import { editorial } from "./editorial";
export { SUPPORT_EMAIL } from "./site-footer";

export function PolicyContact() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-y py-4 text-sm font-medium text-primary">
      <a href={`mailto:${SUPPORT_EMAIL}`} className="text-link">{SUPPORT_EMAIL}</a>
      <Link href="/contact" className="text-link">Support options</Link>
    </div>
  );
}

interface PublicPolicyShellProps {
  badgeLabel: string;
  kickerIcon?: ReactNode;
  kickerText?: string;
  kickerColorClass?: string;
  title: string;
  subtitle: string;
  highlights?: ReactNode;
  sections?: { id: string; label?: string; title?: string }[];
  children: ReactNode;
}

export function PublicPolicyShell({
  badgeLabel, kickerIcon, title, subtitle, sections, children,
}: PublicPolicyShellProps) {
  const words = title.split(" ");
  const accent = words.pop();
  const contents = sections?.length ? (
    <nav aria-label="Contents" className="grid gap-1">
      {sections.map((section) => (
        <a key={section.id} href={`#${section.id}`}
          className="rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-accent hover:text-primary">
          {section.label || section.title}
        </a>
      ))}
    </nav>
  ) : null;

  return (
    <div className="public-page" id="top">
      <SiteHeader />
      <main className="mx-auto w-[90%] max-w-6xl pb-24">
        <section className="mb-10 border-b py-12 sm:mb-16 sm:py-20">
          <nav aria-label="Breadcrumb" className="mb-6 flex items-center gap-3 text-sm text-muted-foreground">
            <Link href="/" className="hover:underline">Home</Link>
            <span aria-hidden="true">/</span>
            <span className="flex items-center gap-2 text-primary">{kickerIcon}{badgeLabel}</span>
          </nav>
          <h1 className="text-balance">{words.join(" ")} <em className={editorial.className + " text-primary"}>{accent}</em></h1>
          <p className="mt-5 max-w-2xl leading-relaxed text-muted-foreground">{subtitle}</p>
        </section>
        <div className={contents ? "grid gap-8 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-20" : ""}>
          {contents && (
            <aside>
              <details className="group rounded-2xl border bg-card p-4 lg:hidden">
                <summary className="flex items-center justify-between font-medium">
                  Contents <ChevronDown size={18} className="group-open:rotate-180" />
                </summary>
                <div className="mt-3">{contents}</div>
              </details>
              <div className="sticky top-24 hidden max-h-[calc(100dvh-7rem)] overflow-auto rounded-2xl border bg-card p-4 lg:block">
                <p className="mb-3 px-3 pt-2 font-semibold">Contents</p>
                {contents}
              </div>
            </aside>
          )}
          <article className={contents ? "policy-copy min-w-0 max-w-[72ch] space-y-12 leading-7" : ""}>
            {children}
          </article>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
