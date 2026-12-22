export function csvCell(value: unknown) {
  const text =
    value == null
      ? ""
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
  const unsafe =
    typeof value === "string" && /^(?:\s*[=+@\-＝＋＠－]|[\t\r\n])/u.test(text);
  return '"' + (unsafe ? "'" : "") + text.replaceAll('"', '""') + '"';
}

export function paymentTotals(
  payments: { payment_status: string; amount: number; refunded_amount?: number }[],
) {
  let captured = 0;
  let pending = 0;
  for (const payment of payments) {
    const status = payment.payment_status.toUpperCase();
    if (status === "CAPTURED" || status === "PAID") captured += payment.amount - (payment.refunded_amount || 0);
    if (status === "AUTHORIZED") pending += payment.amount;
  }
  return { captured, pending };
}

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
export function formatPaise(amount: number) {
  return rupees.format(amount / 100);
}

export function dailyQuota(
  sub: {
    usage_today?: number;
    daily_ai_solves_used?: number;
    ai_usage_limit: number;
    remaining_quota_today?: number;
  } | null,
) {
  if (!sub) return null;
  const used = sub.usage_today ?? sub.daily_ai_solves_used;
  const limit = sub.ai_usage_limit;
  if (
    used == null ||
    !Number.isFinite(used) ||
    !Number.isFinite(limit) ||
    limit < 0 ||
    used < 0
  )
    return null;
  return {
    used,
    limit,
    remaining: sub.remaining_quota_today ?? Math.max(0, limit - used),
    percent: limit ? Math.min(100, Math.round((used * 100) / limit)) : 0,
  };
}
