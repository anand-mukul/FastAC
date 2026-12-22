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
    <PricingTable landing headingLevel="h1"
      initialCoupon={initialCoupon}
      initialPlanId={initialPlanId}
      autoCheckout={autoCheckout}
    />
  );
}

export function PricingPageClient({ faqItems }: { faqItems: FaqItem[] }) {
  return (
    <div id="top" className="public-page">
      <SiteHeader />

      <main className="flex-1 max-w-7xl w-[90vw] mx-auto pt-14 space-y-16">
        <section>
          <Suspense fallback={<PricingTable landing headingLevel="h1" />}>
            <PricingTableWithParams />
          </Suspense>
        </section>

        <Faq title="Billing" items={faqItems} />
      </main>
      <SiteFooter />
    </div>
  );
}
