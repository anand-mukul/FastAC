"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useId } from "react";

export default function Trend({
  points,
}: {
  points: { date: string; amount: number; detail: string }[];
}) {
  const gradient = useId();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart
        data={points}
        margin={{ top: 8, right: 16, bottom: 0, left: 0 }}
      >
        <defs>
          <linearGradient id={gradient} x2="0" y2="1">
            <stop stopColor="var(--primary)" stopOpacity={0.25} />
            <stop offset="1" stopColor="var(--primary)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid
          vertical={false}
          stroke="var(--border)"
          strokeDasharray="3 4"
        />
        <XAxis
          dataKey="date"
          minTickGap={22}
          tickFormatter={(date) => new Date(String(date)+"T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
        />
        <YAxis
          width={56} tickFormatter={(n) => "₹" + Number(n).toLocaleString("en-IN",{notation:"compact",maximumFractionDigits:3})}
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
        />
        <Tooltip
          content={({ payload }) => {
            const row = payload?.[0]?.payload;
            return row ? (
              <div className="rounded-lg border bg-popover text-popover-foreground p-3 text-xs shadow-md">
                <p>{row.date}</p>
                <strong>₹{row.amount}</strong>
                <p>{row.detail}</p>
              </div>
            ) : null;
          }}
        />
        <Area
          dataKey="amount"
          type="monotone"
          stroke="var(--primary)"
          strokeWidth={2.5}
          fill={`url(#${gradient})`}
          isAnimationActive={false}
          dot={points.length === 1}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
