"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type Point = { date: string; cost: number; clicks: number; conversions: number };

/** Daily spend, clicks and conversions for one Google Ads entity. Loaded lazily by EntityDetailClient. */
export default function PerformanceLineChart({
  history,
  format,
}: {
  history: Point[];
  format: (value: number, name: string) => [string, string];
}) {
  return (
    <ResponsiveContainer
      width="100%"
      height="100%"
      minWidth={0}
      minHeight={0}
    >
      <LineChart data={history} margin={{ left: -15, right: 10, top: 8 }}>
        <CartesianGrid vertical={false} strokeDasharray="3 3" />
        <XAxis dataKey="date" tick={{ fontSize: 10 }} />
        <YAxis
          yAxisId="spend"
          tick={{ fontSize: 10 }}
          tickFormatter={(value) => `$${Number(value).toFixed(0)}`}
        />
        <YAxis
          yAxisId="clicks"
          orientation="right"
          tick={{ fontSize: 10 }}
        />
        <Tooltip
          contentStyle={{
            background: "var(--chart-tooltip)",
            borderColor: "var(--border-subtle)",
            borderRadius: 12,
          }}
          formatter={(value, name) => format(Number(value), String(name))}
        />
        <Line
          yAxisId="spend"
          type="monotone"
          dataKey="cost"
          stroke="var(--chart-1)"
          strokeWidth={2.5}
          dot={false}
        />
        <Line
          yAxisId="clicks"
          type="monotone"
          dataKey="clicks"
          stroke="var(--chart-2)"
          strokeWidth={2}
          dot={false}
        />
        <Line
          yAxisId="clicks"
          type="monotone"
          dataKey="conversions"
          stroke="var(--chart-3)"
          strokeWidth={2}
          dot={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
