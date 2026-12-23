import Link from "next/link";
import { PricingPageClient } from "@/components/pricing-page-client";
import type { FaqItem } from "@/components/ui/faq";
import { breadcrumbJsonLd, buildPageMetadata, faqPageJsonLd, serializeJsonLd } from "@/lib/seo";

export const metadata = buildPageMetadata({
  title: "Pricing — One-time INR passes",
  description:
    "Compare FastAC plans: Free Tier (3 AI requests/day), Core Pass (INR 21 for 24 hours, 25 requests), and AutoPilot Pass (INR 61 for 7 days, 200 requests). One-time payments, no auto-renewal.",
  path: "/pricing",
});

const pricingFaqItems: FaqItem[] = [
  {
    id: "billing-model",
    question: "Will my pass renew automatically?",
    answer:
      "No. You pay once in Indian rupees for 24 hours of Core or 7 days of AutoPilot. When your pass ends, you return to Free.",
  },
  {
    id: "payment-methods",
    question: "How can I pay?",
    answer:
      "Razorpay shows the available payment methods at checkout, including UPI, net banking, cards and supported wallets.",
  },
  {
    id: "delivery-timing",
    question: "I paid but my pass isn’t active. What should I do?",
    answer:
      "Your pass activates once Razorpay verifies payment. Check that you’re signed in with the account you used at checkout. If it’s still missing after five minutes, contact support with your payment or order ID before paying again.",
    action: <Link href="/contact">Get help with a payment</Link>,
  },
  {
    id: "refund-policy",
    question: "Can I request a refund?",
    answer:
      "Contact support if you were charged twice or your pass failed to activate. The refund policy explains which payments qualify and how to submit a request.",
    action: <Link href="/refund">Read the refund policy</Link>,
  },
];

export default function PricingPage() {
  const structuredData = [
    breadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Pricing", path: "/pricing" },
    ]),
    faqPageJsonLd(pricingFaqItems),
  ];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
      />
      <PricingPageClient faqItems={pricingFaqItems} />
    </>
  );
}
