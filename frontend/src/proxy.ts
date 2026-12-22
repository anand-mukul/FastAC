import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Next.js Proxy & Security Boundary (proxy.ts)
 * Docs: https://nextjs.org/docs/app/api-reference/file-conventions/proxy
 *
 * Handles:
 * 1. Rewriting legacy /portal paths to /dashboard
 * 2. Skipping guest forms for likely sessions. The API remains the authority.
 * 3. Enforcing CSP & security headers on web pages (allows 'unsafe-eval' and WS HMR in development only)
 * (Note: /api/:path* forwarding runs in app/api/[...path]/route.ts for full Node timeout & multi-cookie support.)
 */
function getDirectApiOrigin(): string {
  if (process.env.NEXT_PUBLIC_USE_DIRECT_API !== "true") return "";
  const raw = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (!raw) return "";
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.origin : "";
  } catch {
    return "";
  }
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isDev = process.env.NODE_ENV === "development";

  // Route only plain guest visits. Query flows (including extension connection,
  // handoff and returnUrl) need AuthScreen. A stale hint therefore cannot loop
  // when Dashboard sends a signed-out visitor to /login?returnUrl=...
  const skipGuestForm = (request.method === "GET" || request.method === "HEAD") &&
    (pathname === "/login" || pathname === "/register") &&
    !search && request.cookies.get("fastac_signed_in")?.value === "1";
  const response = skipGuestForm
    ? NextResponse.redirect(new URL("/dashboard", request.url))
    : pathname === "/portal" || pathname === "/portal/"
    ? NextResponse.rewrite(new URL(`/dashboard${search}`, request.url))
    : NextResponse.next();
  const isPrivateOrAuth =
    /^\/(?:admin|dashboard|portal|api|login|register|forgot-password|reset-password|approve-device|verify-email)(?:\/|$)/.test(pathname);
  if (isPrivateOrAuth) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  if (isPrivateOrAuth && !pathname.startsWith("/api/")) {
    response.headers.set("Cache-Control", "private, no-store");
  }
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("X-Content-Type-Options", "nosniff");
  const googlePage = pathname === "/login" || pathname === "/register" || pathname === "/dashboard/security";
  response.headers.set("Referrer-Policy", googlePage ? "strict-origin-when-cross-origin" : "no-referrer");
  if (googlePage) response.headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  const scriptSrc = [
    "script-src 'self' 'unsafe-inline'",
    isDev ? "'unsafe-eval'" : "",
    "https://checkout.razorpay.com https://*.razorpay.com https://accounts.google.com",
  ].filter(Boolean).join(" ");
  const connectSrc = [
    "connect-src 'self' https://*.razorpay.com https://accounts.google.com",
    getDirectApiOrigin(),
    isDev ? "ws: wss:" : "",
  ].filter(Boolean).join(" ");
  response.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "img-src 'self' data: https:",
      "font-src 'self' data: https:",
      "style-src 'self' 'unsafe-inline' https:",
      scriptSrc,
      "frame-src https://api.razorpay.com https://checkout.razorpay.com https://*.razorpay.com https://accounts.google.com",
      connectSrc,
    ].join("; "),
  );

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|zip|mp4|webm|woff2)$).*)",
  ],
};

