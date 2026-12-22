"use client";

import dynamic from "next/dynamic";

const Trend = dynamic(() => import("./trend"), {
  ssr: false,
  loading: () => (
    <div
      className="h-full animate-pulse rounded-lg bg-muted"
      aria-label="Loading chart"
    />
  ),
});

type Point = { date: string } & (
  { revenue: number; payments: number } | { costInr: number; costUsd: number }
);

export function TrendPanel({ data, label }: { data: Point[]; label: string }) {
  if (!data.length)
    return (
      <p className="grid h-full place-items-center text-sm text-muted-foreground">
        No data for this period
      </p>
    );
  const points = data.map((row) => ({
    date: row.date,
    amount: "revenue" in row ? row.revenue : row.costInr,
    detail:
      "payments" in row
        ? row.payments + (row.payments === 1 ? " capture" : " captures")
        : "$" + row.costUsd.toFixed(5),
  }));
  return (
    <div className="admin-trend h-full overflow-auto">
      <div className="admin-plot h-[85%]" aria-hidden="true">
        <Trend points={points} />
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer py-2 font-medium text-primary">
          View daily values
        </summary>
        <table className="w-full text-right">
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr>
              <th className="text-left">Date</th>
              <th>{label} (INR)</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {points.map((row) => (
              <tr key={row.date} className="border-t">
                <td className="py-2 text-left">{row.date}</td>
                <td>
                  ₹
                  {row.amount.toLocaleString("en-IN", {
                    maximumFractionDigits: 5,
                  })}
                </td>
                <td>{row.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

export function Ranking({
  rows,
}: {
  rows: { name: string; value: number; usd?: number }[];
}) {
  if (!rows.length)
    return (
      <p className="grid h-full place-items-center text-sm text-muted-foreground">
        No data for this period
      </p>
    );
  const sorted = [...rows].sort((a, b) => b.value - a.value);
  const max = sorted[0].value || 1;
  return (
    <ol className="h-full space-y-4 overflow-auto pr-2">
      {sorted.map(({ name, value, usd }, index) => (
        <li key={name + index} className="space-y-1.5 text-xs">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 font-medium">{name}</span>
            <span className="shrink-0 tabular-nums">
              {usd === undefined ? (
                value.toLocaleString()
              ) : (
                <>
                  ₹{value.toFixed(3)}{" "}
                  <span className="text-muted-foreground">
                    / ${usd.toFixed(5)}
                  </span>
                </>
              )}
            </span>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-muted"
            aria-hidden="true"
          >
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: (value / max) * 100 + "%" }}
            />
          </div>
        </li>
      ))}
    </ol>
  );
}
