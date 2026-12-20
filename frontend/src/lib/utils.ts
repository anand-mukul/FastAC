export { cn } from "cn";

export function resolveSafeReturnUrl(raw: string | null): string {
  if (
    !raw ||
    !/^\/(?:dashboard|admin|pricing)(?:[/?#]|$)/.test(raw) ||
    /[\\\x00-\x1f]/.test(raw)
  )
    return "/dashboard";
  const url = new URL(raw, "https://fastac.invalid");
  if (!/^\/(?:dashboard|admin|pricing)(?:\/|$)/.test(url.pathname))
    return "/dashboard";
  return url.pathname + url.search + url.hash;
}
