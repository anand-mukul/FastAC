import Link from "next/link";
import { editorial } from "@/components/public/editorial";
import { HeroKey } from "@/components/landing/hero-key";
import { SwitchArt } from "@/components/landing/switch-art";
import styles from "@/components/landing/studio.module.css";
import { BoardTraces } from "@/components/landing/board-traces";
import { PricingTable } from "@/components/PricingTable";
import { ExtensionModal } from "@/components/extension-modal";
import { Faq, type FaqItem } from "@/components/ui/faq";
import { SiteFooter } from "@/components/public/site-footer";
import { SiteHeader } from "@/components/landing/site-header";
import { WorkspaceMockup } from "@/components/landing/workspace-mockup";
import { ProductIntro } from "@/components/landing/product-intro";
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

const questions: FaqItem[] = [
  {
    id: "free",
    question: "What can I try for free?",
    answer:
      "Try the examples on this page without signing in. With a free account, you get daily AI requests in the Chrome extension and can copy solutions into your editor.",
    action: <a href="#workspace">Explore the examples</a>,
  },
  {
    id: "install",
    question: "How do I install FastAC?",
    answer:
      "Use Chrome on a computer. Download and unzip the extension, then load the folder in Chrome’s Developer mode. Sign in from the side panel and approve the installation by email.",
    action: <ExtensionModal><button type="button">Get the ZIP and setup instructions</button></ExtensionModal>,
  },
  {
    id: "editors",
    question: "Where can I use the extension?",
    answer:
      "FastAC works with Ace and Monaco in CodeChef Practice and VS Code Web in Cloud Labs. Supported languages include C++, Java, Python, SQL, C#, JavaScript and TypeScript.",
  },
  {
    id: "insertion",
    question: "Can I review code before applying it?",
    answer:
      "Yes. Read the suggestion in the side panel and copy it when you’re ready. Core and AutoPilot also let you insert code directly into supported editors.",
  },
  {
    id: "privacy",
    question: "What happens to code I send for AI help?",
    answer:
      "FastAC sends the relevant code and problem description to the AI provider to generate a response. Remove passwords, API keys and other sensitive data before sending a request.",
    action: <Link href="/privacy">Read the privacy policy</Link>,
  },
  {
    id: "managed-ai",
    question: "Do I need my own AI API key?",
    answer:
      "No. FastAC connects to the AI provider for you. Each plan includes AI requests, and paid passes offer deeper reasoning for harder problems.",
  },
  {
    id: "billing",
    question: "When does my pass start, and will it renew?",
    answer:
      "Your pass starts when Razorpay verifies payment. Use the same FastAC account in the extension. There’s no automatic renewal. When the pass expires, you return to Free.",
    action: <Link href="/pricing#faq">More about payments and refunds</Link>,
  },
];

export default async function LandingPage() {
  const [
    cppSolvedHtml,
    cppStarterHtml,
    javaCartHtml,
    javaItemHtml,
    sqlQueryHtml,
    sqlStarterHtml,
  ] = await Promise.all([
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
    <div id="top" className={"public-page " + styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
      />
      <SiteHeader landing />
      <main>
        <ProductIntro>
          <HeroKey>
            <SwitchArt showGrid={false} />
            <BoardTraces />
          </HeroKey>
        </ProductIntro>
        <section id="workspace" className={styles.workArea} aria-labelledby="sample-title">
          <div className={styles.work}>
            <div>
              <h2 id="sample-title">
                Try it on <em className={editorial.className}>sample code.</em>
              </h2>
              <p>
                Preview a fix in C++ or SQL, or explore two Java files. No account needed. Your AI limit stays the same.
              </p>
            </div>
            <WorkspaceMockup
              snippets={{
                cppSolvedHtml,
                cppStarterHtml,
                javaCartHtml,
                javaItemHtml,
                sqlQueryHtml,
                sqlStarterHtml,
              }}
            />
          </div>
        </section>
        <section id="passes" className="mx-auto">
          <PricingTable landing />
        </section>
        <Faq items={questions} />
      </main>
      <SiteFooter />
    </div>
  );
}
