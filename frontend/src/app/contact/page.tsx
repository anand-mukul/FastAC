import type { Metadata } from "next";
import Link from "next/link";
import { SiteHeader } from "@/components/landing/site-header";
import { SiteFooter, SUPPORT_EMAIL } from "@/components/public/site-footer";
import { editorial } from "@/components/public/editorial";
import { CopyAddress } from "./copy-address";
import { Postmark } from "./postmark";
import styles from "./contact.module.css";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Contact support",
  description:
    "Contact FastAC digital support for Razorpay payment inquiries, refund requests, account activation help, or technical assistance.",
  path: "/contact",
});

const policies = [
  ["/refund", "Refund policy", "Eligibility and timelines"],
  ["/shipping", "Delivery policy", "Pass activation"],
  ["/terms", "Terms and conditions", "Using FastAC"],
] as const;

export default function ContactPage() {
  return (
    <div className="public-page" id="top">
      <SiteHeader />
      <main className={styles.page}>
        <div className={styles.letter}>
          <div className={styles.intro}>
            <h1>Contact <em className={editorial.className}>support</em></h1>
            <p>Write to us about your account, a payment or the Chrome extension.</p>
            <div className={styles.address}>
              <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
              <CopyAddress address={SUPPORT_EMAIL} />
            </div>
          </div>
          <Postmark />
        </div>
        <section className={styles.tickets}>
          <div>
            <h2>Support tickets</h2>
            <p>Start a request or follow up on a conversation in your dashboard.</p>
          </div>
          <Link href="/dashboard/support">Open support tickets</Link>
        </section>
        <section className={styles.billing}>
          <div>
            <h2>Billing questions</h2>
            <p>Include your FastAC account email, a brief description and the order or payment ID from your Razorpay receipt.</p>
            <p>We review billing, payment verification and refund requests within <strong>24 business hours</strong>, Monday to Saturday.</p>
          </div>
          <nav aria-label="Billing policies">
            {policies.map(([href, label, detail]) => (
              <Link href={href} key={href}>
                <span>{label}</span><small>{detail}</small>
              </Link>
            ))}
          </nav>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
