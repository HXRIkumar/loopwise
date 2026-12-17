"use client";

import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const AXIS = { fontSize: 11, fill: "var(--muted-foreground)" };
const tooltipStyle = {
  contentStyle: {
    background: "var(--popover)",
    border: "1px solid var(--border)",
    borderRadius: 10,
    fontSize: 12,
    color: "var(--popover-foreground)",
  },
  cursor: { fill: "var(--muted)", opacity: 0.4 },
};

export function EvalTrendChart({ data }: { data: { label: string; passRate: number; ungroundedPct: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
        <YAxis domain={[0, 100]} tick={AXIS} tickLine={false} axisLine={false} unit="%" />
        <Tooltip {...tooltipStyle} formatter={(v, name) => [`${Number(v ?? 0).toFixed(1)}%`, name === "passRate" ? "pass rate" : "ungrounded numbers"]} />
        <Bar dataKey="passRate" fill="var(--primary)" radius={[6, 6, 0, 0]} maxBarSize={44} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function RunsChart({ data }: { data: { day: string; runs: number; p95: number | null }[] }) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <ComposedChart data={data} margin={{ top: 8, right: 0, left: -16, bottom: 0 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
        <XAxis dataKey="day" tick={AXIS} tickLine={false} axisLine={false} />
        <YAxis yAxisId="runs" tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
        <YAxis yAxisId="ms" orientation="right" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={(v: number) => `${(v / 1000).toFixed(0)}s`} />
        <Tooltip
          {...tooltipStyle}
          formatter={(v, name) => (name === "p95" ? [`${(Number(v ?? 0) / 1000).toFixed(1)} s`, "p95 latency"] : [String(v ?? 0), "runs"])}
        />
        <Bar yAxisId="runs" dataKey="runs" fill="var(--primary)" opacity={0.85} radius={[6, 6, 0, 0]} maxBarSize={28} isAnimationActive={false} />
        <Line yAxisId="ms" dataKey="p95" stroke="#8b5cf6" strokeWidth={2} dot={{ r: 3 }} connectNulls isAnimationActive={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
