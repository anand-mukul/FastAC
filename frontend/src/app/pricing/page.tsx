import { PricingPageClient } from "@/components/pricing-page-client";
import type { FaqItem } from "@/components/ui/faq";
import { breadcrumbJsonLd, buildPageMetadata, faqPageJsonLd, serializeJsonLd } from "@/lib/seo";

export const metadata = buildPageMetadata({
  title: "Pricing — One-time INR passes",
  description:
    "Compare FastAC plans: Free Tier (5 solves/day), Core Pass (INR 21 for 24 hours), and AutoPilot Pass (INR 61 for 7 days with BYOK). One-time payments, no auto-renewal.",
  path: "/pricing",
});

const pricingFaqItems: FaqItem[] = [
  {
    id: "billing-model",
    category: "Billing",
    question: "Are Core Pass and AutoPilot Pass auto-renewing subscriptions?",
    answer:
      "No. Both paid passes are strictly one-time digital access passes billed in INR through Razorpay. When your 24-hour or 7-day pass expires, your account reverts automatically to the Free Tier without any recurring charges or auto-debit.",
  },
  {
    id: "delivery-timing",
    category: "Delivery",
    question: "How quickly is my pass activated after payment?",
    answer:
      "Immediately after Razorpay payment verification completes, your account tier and updated daily quotas become active in real time across the dashboard and Chrome extension.",
  },
  {
    id: "payment-methods",
    category: "Payments",
    question: "Which payment methods are accepted?",
    answer:
      "We accept UPI, NetBanking, credit and debit cards, and supported wallets via Razorpay Standard Checkout.",
  },
  {
    id: "refund-policy",
    category: "Refunds",
    question: "How do cancellations or refunds work?",
    answer:
      "Contact support if you were charged twice or your pass failed to activate. The refund policy explains eligibility.",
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
