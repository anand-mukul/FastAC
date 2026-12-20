import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const UPSTREAM_TIMEOUT_MS = 55_000;

function resolveBackendBaseUrl(): string {
  const raw =
    process.env.BACKEND_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8000";
  return raw.replace(/\/$/, "");
}

function extractClientIp(req: NextRequest): string {
  const raw =
    req.headers.get("x-vercel-forwarded-for") ||
    req.headers.get("x-real-ip") ||
    req.headers.get("x-forwarded-for") ||
    "";
  return raw.split(",")[0]?.trim() || "";
}

async function proxyToBackend(req: NextRequest): Promise<NextResponse> {
  const backendBase = resolveBackendBaseUrl();
  const { pathname, search } = req.nextUrl;
  const targetUrl = `${backendBase}${pathname}${search}`;

  const fwdHeaders = new Headers(req.headers);
  fwdHeaders.delete("x-fastac-proxy-secret");
  fwdHeaders.delete("x-fastac-client-ip");
  fwdHeaders.delete("host");
  fwdHeaders.delete("connection");
  fwdHeaders.delete("content-length");

  const proxySecret = (process.env.INTERNAL_PROXY_SECRET || "").trim();
  const clientIp = extractClientIp(req);
  if (proxySecret && clientIp) {
    fwdHeaders.set("x-fastac-proxy-secret", proxySecret);
    fwdHeaders.set("x-fastac-client-ip", clientIp);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const hasBody = !["GET", "HEAD"].includes(req.method.toUpperCase());
    const body = hasBody ? await req.arrayBuffer() : undefined;

    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers: fwdHeaders,
      body: body && body.byteLength > 0 ? body : undefined,
      redirect: "manual",
      signal: controller.signal,
    });
    clearTimeout(timer);

    const resHeaders = new Headers(upstream.headers);
    resHeaders.set("Cache-Control", "private, no-store");
    resHeaders.delete("transfer-encoding");
    resHeaders.delete("connection");
    resHeaders.delete("content-encoding");
    resHeaders.delete("content-length");

    // Preserve multiple Set-Cookie headers cleanly without comma-folding
    const rawSetCookies =
      typeof upstream.headers.getSetCookie === "function"
        ? upstream.headers.getSetCookie()
        : [];
    if (rawSetCookies.length > 0) {
      resHeaders.delete("set-cookie");
      for (const cookieStr of rawSetCookies) {
        resHeaders.append("set-cookie", cookieStr);
      }
    }

    // Browser sessions use HttpOnly cookies. Keep bearer credentials out of web responses.
    if (upstream.ok && rawSetCookies.some(value => value.startsWith("fastac_access_token=")) &&
        /^\/api\/auth\/(login|refresh|google|handoff\/exchange)$/.test(pathname)) {
      const { user } = await upstream.json();
      return NextResponse.json({ user }, { status: upstream.status, headers: resHeaders });
    }

    return new NextResponse(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: resHeaders,
    });
  } catch (err: unknown) {
    clearTimeout(timer);
    const isAbort = err instanceof Error && err.name === "AbortError";
    return NextResponse.json(
      {
        success: false,
        error_code: isAbort ? "GATEWAY_TIMEOUT" : "BAD_GATEWAY",
        detail: isAbort
          ? "Backend API request timed out (server waking up or overloaded). Please retry."
          : "Backend API is currently unreachable.",
      },
      { status: isAbort ? 504 : 502 },
    );
  }
}

export const GET = proxyToBackend;
export const POST = proxyToBackend;
export const PUT = proxyToBackend;
export const PATCH = proxyToBackend;
export const DELETE = proxyToBackend;
export const OPTIONS = proxyToBackend;
export const HEAD = proxyToBackend;
