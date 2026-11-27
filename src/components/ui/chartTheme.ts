import type { CSSProperties } from "react";

/**
 * Shared recharts styling: token colours (theme-aware via CSS variables), thin lines,
 * quiet axes, no vertical grid. Spread these into recharts props, e.g. <XAxis {...chartAxis} />.
 */
export const chartSeries = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--chart-6)"];

export const chartAxis = {
  stroke: "var(--chart-axis)",
  tick: { fill: "var(--chart-axis)", fontSize: 11 },
  tickLine: false,
  axisLine: false,
  tickMargin: 8,
} as const;

export const chartGrid = { stroke: "var(--chart-grid)", strokeDasharray: "3 4", vertical: false } as const;

export const chartLine = { type: "monotone", strokeWidth: 2, dot: false, activeDot: { r: 4, strokeWidth: 0 } } as const;

export const chartTooltipStyle: CSSProperties = {
  background: "var(--chart-tooltip)",
  border: "1px solid var(--border-subtle)",
  borderRadius: 12,
  boxShadow: "var(--elev-3)",
  color: "var(--text-primary)",
  fontSize: 12,
  padding: "8px 12px",
};

export const chartTooltip = {
  contentStyle: chartTooltipStyle,
  labelStyle: { color: "var(--text-secondary)", fontWeight: 700, marginBottom: 4 },
  itemStyle: { color: "var(--text-primary)", padding: 0 },
  cursor: { stroke: "var(--border-strong)", strokeWidth: 1 },
} as const;
