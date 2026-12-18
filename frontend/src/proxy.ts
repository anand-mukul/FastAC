import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * Next.js Edge Proxy & Network Boundary Convention (proxy.ts)
 * Docs: https://nextjs.org/docs/app/api-reference/file-conventions/proxy
 *
 * Runs before requests are completed to handle:
 * 1. Rewriting /portal to /dashboard
 * 2. Reverse proxying /api/:path* to the backend service
 * 3. Enforcing production security headers
 */

/**
 * Next.js Proxy & Security Boundary (proxy.ts)
 * Docs: https://nextjs.org/docs/app/api-reference/file-conventions/proxy
 *
 * Handles:
 * 1. Rewriting legacy /portal paths to /dashboard
 * 2. Enforcing production CSP & security headers on web pages
 * (Note: /api/:path* forwarding runs in app/api/[...path]/route.ts for full Node timeout & multi-cookie support.)
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // 1. Rewrite legacy /portal to modern /dashboard
  if (pathname === "/portal" || pathname === "/portal/") {
    return NextResponse.rewrite(new URL(`/dashboard${search}`, request.url));
  }

  // 2. Security response headers for web workspace pages
  const response = NextResponse.next();
  response.headers.set("X-Frame-Options", "SAMEORIGIN");
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("X-XSS-Protection", "1; mode=block");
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
      "script-src 'self' 'unsafe-inline' https://checkout.razorpay.com https://*.razorpay.com https://accounts.google.com",
      "frame-src https://api.razorpay.com https://checkout.razorpay.com https://*.razorpay.com https://accounts.google.com",
      "connect-src 'self' https: http://127.0.0.1:8000 http://localhost:8000",
    ].join("; "),
  );

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|zip)$).*)",
  ],
};

