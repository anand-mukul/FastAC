"use client";

import React, { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { PricingTable } from "@/components/PricingTable";
import { Faq, type FaqItem } from "@/components/ui/faq";
import { SiteFooter } from "@/components/public/site-footer";
import { SiteHeader } from "@/components/landing/site-header";

function PricingTableWithParams() {
  const searchParams = useSearchParams();
  const initialCoupon = (searchParams.get("coupon") || searchParams.get("coupon_code") || "").toUpperCase();
  const initialPlanId = (searchParams.get("plan_id") || "").toUpperCase();
  const autoCheckout = searchParams.get("checkout") === "1";

  return (
    <PricingTable
      initialCoupon={initialCoupon}
      initialPlanId={initialPlanId}
      autoCheckout={autoCheckout}
    />
  );
}

export function PricingPageClient({ faqItems }: { faqItems: FaqItem[] }) {
  return (
    <div className="public-page">
      <SiteHeader />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-14 pb-20 space-y-16">
        <section className="max-w-2xl space-y-3">
          <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-foreground">
            Plans and pricing
          </h1>
          <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
            Start with five free solves a day. Paid passes start when Razorpay verifies your payment and expire without renewing.
          </p>
        </section>

        <section>
          <h2 className="sr-only">Available passes</h2>
          <Suspense fallback={<PricingTable />}>
            <PricingTableWithParams />
          </Suspense>
        </section>

        <section className="max-w-3xl space-y-6">
          <h2 className="text-2xl font-semibold tracking-tight">Billing questions</h2>
          <Faq items={faqItems} />
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
