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
          tickFormatter={(date) => String(date).slice(5)}
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
        />
        <YAxis
          tickFormatter={(n) => "₹" + n}
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
        />
        <Tooltip
          content={({ payload }) => {
            const row = payload?.[0]?.payload;
            return row ? (
              <div className="rounded-lg border bg-popover p-3 text-xs shadow-md">
                <p>{row.date}</p>
                <strong>₹{row.amount}</strong>
                <p>{row.detail}</p>
              </div>
            ) : null;
          }}
        />
        <Area
          dataKey="amount"
          type="linear"
          stroke="var(--primary)"
          strokeWidth={2}
          fill={`url(#${gradient})`}
          isAnimationActive={false}
          dot={points.length === 1}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
