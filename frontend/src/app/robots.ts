import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

const DISALLOW_PATHS = [
  "/admin",
  "/admin/",
  "/dashboard",
  "/dashboard/",
  "/api/",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: DISALLOW_PATHS,
      },
      {
        userAgent: ["GPTBot", "OAI-SearchBot", "ClaudeBot", "PerplexityBot"],
        allow: ["/", "/pricing", "/contact", "/privacy", "/terms", "/refund", "/shipping", "/llms.txt"],
        disallow: DISALLOW_PATHS,
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
