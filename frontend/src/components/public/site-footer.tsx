import Link from "next/link";

export const SUPPORT_EMAIL = "mukulanand.dev@gmail.com";

export function SiteFooter() {
  return (
    <footer className="border-t bg-card text-muted-foreground text-sm">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-4 py-8 sm:px-6">
        <p>© {new Date().getFullYear()} FastAC</p>
        <nav aria-label="Policies and support" className="flex flex-wrap items-center gap-x-6 gap-y-3">
          {Object.entries({ "/privacy": "Privacy", "/terms": "Terms", "/refund": "Refunds", "/shipping": "Delivery", "/contact": "Contact" }).map(([href, label]) =>
            <Link href={href} key={href} className="hover:text-primary">{label}</Link>
          )}
        </nav>
        <a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-primary">{SUPPORT_EMAIL}</a>
      </div>
    </footer>
  );
}
