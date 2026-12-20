import type { Metadata } from "next";

const DEFAULT_SITE_URL = "https://fastac.vercel.app";

export function getSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!raw) return DEFAULT_SITE_URL;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.origin;
    }
  } catch {
    // Fall back to canonical production origin.
  }
  return DEFAULT_SITE_URL;
}

export const SITE_URL = getSiteUrl();
export const SITE_NAME = "FastAC";
export const DEFAULT_DESCRIPTION =
  "FastAC is a Chrome extension and coding assistant for CodeChef and Cloud Labs. Review solutions, diagnose errors, and apply edits from the side panel.";

export function buildPageMetadata({
  title,
  description,
  path,
  noIndex = false,
}: {
  title: string;
  description: string;
  path: string;
  noIndex?: boolean;
}): Metadata {
  const canonical = path.startsWith("/") ? path : `/${path}`;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      title,
      description,
      url: canonical,
      images: [
        {
          url: "/og-image.png",
          width: 1200,
          height: 630,
          alt: "FastAC — Coding tools for CodeChef and cloud labs",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: ["/og-image.png"],
    },
    robots: noIndex
      ? { index: false, follow: false }
      : {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            "max-image-preview": "large",
            "max-snippet": -1,
            "max-video-preview": -1,
          },
        },
  };
}

export function serializeJsonLd(data: unknown): string {
  // Escape "<" to prevent closing the inline script element.
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: SITE_URL,
    logo: `${SITE_URL}/icon-512.png`,
    email: "mukulanand.dev@gmail.com",
    contactPoint: {
      "@type": "ContactPoint",
      contactType: "customer support",
      email: "mukulanand.dev@gmail.com",
      url: `${SITE_URL}/contact`,
    },
  };
}

export function websiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: SITE_URL,
    description: DEFAULT_DESCRIPTION,
  };
}

export function softwareAppJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: SITE_NAME,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Chrome, Chromium",
    url: SITE_URL,
    description: DEFAULT_DESCRIPTION,
    featureList: [
      "Side panel coding assistant for CodeChef Practice and VS Code Web Cloud Labs",
      "Support for C++, Java, Python, SQL, C#, JavaScript, and TypeScript",
      "Review suggested code before copying or inserting into the editor",
      "Multi-file workspace editing and export",
      "Bring Your Own Key (BYOK) encryption in Chrome extension storage on AutoPilot Pass",
    ],
    offers: [
      {
        "@type": "Offer",
        name: "Free Tier",
        price: "0",
        priceCurrency: "INR",
        url: `${SITE_URL}/pricing`,
        description: "5 requests per day on 1 device.",
      },
      {
        "@type": "Offer",
        name: "Core Pass",
        price: "21",
        priceCurrency: "INR",
        url: `${SITE_URL}/pricing`,
        description: "One-time 24-hour pass with 25 requests/day on 1 device. Does not auto-renew.",
      },
      {
        "@type": "Offer",
        name: "AutoPilot Pass",
        price: "61",
        priceCurrency: "INR",
        url: `${SITE_URL}/pricing`,
        description: "One-time 7-day pass with 100 requests/day, up to 3 devices, multi-file support, and BYOK. Does not auto-renew.",
      },
    ],
  };
}

export function faqPageJsonLd(items: { question: string; answer: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: `${SITE_URL}${item.path.startsWith("/") ? item.path : `/${item.path}`}`,
    })),
  };
}
