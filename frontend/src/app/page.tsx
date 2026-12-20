import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ExtensionModal } from "@/components/extension-modal";
import { PricingTable } from "@/components/PricingTable";
import { Faq } from "@/components/ui/faq";
import { SiteFooter } from "@/components/public/site-footer";
import { SiteHeader } from "@/components/landing/site-header";
import { WorkspaceMockup } from "@/components/landing/workspace-mockup";
import { ProductFeatures } from "@/components/landing/bento-architecture";
import { ProductDemo } from "@/components/landing/product-demo";
import { highlightCodeServer } from "@/lib/shiki-highlight";
import {
  buildPageMetadata,
  DEFAULT_DESCRIPTION,
  faqPageJsonLd,
  organizationJsonLd,
  serializeJsonLd,
  softwareAppJsonLd,
  websiteJsonLd,
} from "@/lib/seo";

export const metadata = buildPageMetadata({
  title: "FastAC — Coding tools for CodeChef and cloud labs",
  description: DEFAULT_DESCRIPTION,
  path: "/",
});

const cppSolved = `#include <algorithm>
#include <vector>

long long range(const std::vector<int>& a) {
    if (a.empty()) return 0;
    auto [lo, hi] = std::minmax_element(
        a.begin(), a.end()
    );
    return static_cast<long long>(*hi) - *lo;
}`;

const cppStarter = `#include <vector>

long long range(const std::vector<int>& a) {
    // Find the difference between max and min.
    return 0;
}`;

const javaCart = `import java.util.List;

record Cart(List<Item> items) {
    long totalPaise() {
        return items.stream()
            .mapToLong(Item::lineTotal)
            .sum();
    }
}`;

const javaItem = `record Item(long unitPaise, int quantity) {
    long lineTotal() {
        return unitPaise * quantity;
    }
}`;

const sqlSolved = `SELECT
    o.order_id,
    c.customer_name,
    o.total
FROM orders o
LEFT JOIN customers c
  ON o.customer_id = c.customer_id
ORDER BY o.order_id;`;

const sqlStarter = `-- Include the customer name for each order.
SELECT order_id, total FROM orders;`;

const questions = [
  {
    id: "editors",
    question: "Which editors does FastAC support?",
    answer: "Use the Chrome extension with Ace and Monaco on CodeChef Practice or VS Code Web in Cloud Labs. Supported languages include C++, Java, Python, SQL, C#, JavaScript and TypeScript.",
  },
  {
    id: "insertion",
    question: "Can I review changes before applying them?",
    answer: "Yes. Review the suggested code in the side panel, then copy it or apply it to the editor. For multi-file projects, you can export just the edited files.",
  },
  {
    id: "byok",
    question: "Can I use my own API key?",
    answer: "The AutoPilot pass lets you connect a supported provider in the extension. Requests with your key use that provider’s billing and limits.",
  },
  {
    id: "billing",
    question: "Do paid passes renew automatically?",
    answer: "No. Each pass is a one-time purchase in Indian rupees. When it expires, you return to the free plan.",
  },
  {
    id: "delivery",
    question: "How do I activate my pass?",
    answer: "Once Razorpay verifies your payment, sign in to the extension with the same FastAC account you used at checkout.",
  },
];

export default async function LandingPage() {
  const [cppSolvedHtml, cppStarterHtml, javaCartHtml, javaItemHtml, sqlQueryHtml, sqlStarterHtml] = await Promise.all([
    highlightCodeServer(cppSolved, "cpp"),
    highlightCodeServer(cppStarter, "cpp"),
    highlightCodeServer(javaCart, "java"),
    highlightCodeServer(javaItem, "java"),
    highlightCodeServer(sqlSolved, "sql"),
    highlightCodeServer(sqlStarter, "sql"),
  ]);

  const structuredData = [
    organizationJsonLd(),
    websiteJsonLd(),
    softwareAppJsonLd(),
    faqPageJsonLd(questions),
  ];

  return (
    <div className="public-page">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
      />
      <SiteHeader />
      <main>
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[.9fr_1.1fr] lg:gap-14 lg:py-20">
          <div className="space-y-6">
            <h1 className="max-w-xl text-balance text-[2.5rem] font-semibold leading-[1.08] tracking-[-.05em] sm:text-5xl lg:text-[3.5rem]">
              Solve practice problems in your editor.
            </h1>
            <p className="max-w-xl text-lg leading-relaxed text-muted-foreground">
              FastAC adds a coding assistant to CodeChef and Cloud Labs. Review a solution, find errors and apply edits from the Chrome side panel.
            </p>
            <div className="flex flex-wrap items-center gap-5 pt-1">
              <ExtensionModal />
              <a href="#passes" className="inline-flex min-h-11 items-center gap-2 font-medium text-primary hover:underline">
                View plans <ArrowRight size={17}/>
              </a>
            </div>
            <p className="text-sm text-muted-foreground">Five free solves a day. No card required.</p>
          </div>
          <WorkspaceMockup snippets={{cppSolvedHtml, cppStarterHtml, javaCartHtml, javaItemHtml, sqlQueryHtml, sqlStarterHtml}}/>
        </div>
        <section id="architecture" className="border-y bg-card">
          <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-16">
            <h2 className="sr-only">Extension features</h2>
            <ProductFeatures />
          </div>
        </section>
        <section id="demo" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <ProductDemo />
        </section>
        <section id="passes" className="mx-auto max-w-6xl space-y-8 border-t px-4 py-16 sm:px-6">
          <div className="space-y-3">
            <h2 className="text-3xl font-semibold tracking-tight">Plans and pricing</h2>
            <p className="text-muted-foreground">Paid passes start after payment verification and expire without renewing.</p>
          </div>
          <PricingTable />
          <p className="text-sm text-muted-foreground">
            Read our <Link href="/shipping" className="text-primary underline underline-offset-4">delivery policy</Link> and <Link href="/refund" className="text-primary underline underline-offset-4">refund policy</Link>.
          </p>
        </section>
        <section id="faq" className="border-t bg-card">
          <div className="mx-auto grid max-w-6xl gap-8 px-4 py-16 sm:px-6 lg:grid-cols-[1fr_2fr]">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight">Common questions</h2>
              <Link href="/contact" className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline">Contact support <ArrowRight size={15}/></Link>
            </div>
            <Faq items={questions} />
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
