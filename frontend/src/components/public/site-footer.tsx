import Link from "next/link";
import { ArrowUp, Mail } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import styles from "./site-footer.module.css";

export const SUPPORT_EMAIL = "mukulanand.dev@gmail.com";

const groups = {
  Product: { "/#demo": "How it works", "/#workspace": "Examples", "/pricing": "Pricing" },
  Support: { "/#faq": "Common questions", "/contact": "Contact", "/dashboard/support": "Support tickets" },
  Policies: { "/privacy": "Privacy", "/terms": "Terms", "/refund": "Refunds", "/shipping": "Delivery" },
};

export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div>
        <div className={styles.columns}>
          <div className={styles.identity}>
            <Link href="/" className={styles.brand}>
              <BrandMark className="size-10 text-[#95ffce]" /> FastAC
            </Link>
            <a href={`mailto:${SUPPORT_EMAIL}`} className={styles.email}>
              <Mail size={16} strokeWidth={1.6} aria-hidden />
              <span>{SUPPORT_EMAIL}</span>
            </a>
            <svg
              className={styles.traces}
              viewBox="0 0 420 106"
              fill="none"
              stroke="currentColor"
              aria-hidden="true"
            >
              <path d="M0 28H85L113 56H205L243 18H303M0 38H81L109 66H209L247 28H284M0 48H77L105 76H213L251 38H332L356 14H392" />
              <path d="M0 58H73L101 86H217L255 48H336L360 24H378M0 68H69L97 96H221L259 58H340L364 34H410" />
              <path d="M0 18H89L117 46H155M0 8H93L121 36H193L219 10H245M253 81H313L326 68H345" />
              <g strokeWidth="1.25">
                <circle cx="306" cy="18" r="3" />
                <circle cx="287" cy="28" r="3" />
                <circle cx="395" cy="14" r="3" />
                <circle cx="381" cy="24" r="3" />
                <circle cx="413" cy="34" r="3" />
                <circle cx="158" cy="46" r="3" />
                <circle cx="248" cy="10" r="3" />
                <circle cx="250" cy="81" r="3" />
                <circle cx="348" cy="68" r="3" />
              </g>
            </svg>
          </div>
          <nav aria-label="Policies and support" className={styles.links}>
            {Object.entries(groups).map(([title, links]) => (
              <div key={title}>
                <h2>{title}</h2>
                {Object.entries(links).map(([href, label]) => (
                  <Link href={href} key={href}>{label}</Link>
                ))}
              </div>
            ))}
          </nav>
        </div>
        <div className={styles.base}>
          <p>© {new Date().getFullYear()} FastAC</p>
          <a href="#top">Back to top <ArrowUp size={15} aria-hidden /></a>
        </div>
      </div>
    </footer>
  );
}
