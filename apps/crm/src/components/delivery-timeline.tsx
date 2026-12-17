"use client";

import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatElapsed } from "@/components/format-time";

/** One bucket of the cumulative delivery timeline: how many messages had reached each stage by `t`. */
export type TimelinePoint = {
  t: number; // ms since the first event
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  converted: number;
};

const SERIES = [
  { key: "sent", label: "Sent", color: "var(--funnel-5)" },
  { key: "delivered", label: "Delivered", color: "var(--funnel-4)" },
  { key: "opened", label: "Opened", color: "var(--funnel-2)" },
  { key: "clicked", label: "Clicked", color: "var(--chart-3)" },
  { key: "converted", label: "Converted", color: "var(--funnel-convert)" },
] as const;

/**
 * Cumulative delivery timeline for one campaign, built from its real CommunicationEvent timestamps.
 * Areas overlap (not stacked): each stage is a subset of the one before, so the gaps between curves
 * are the drop-off at that moment.
 */
export function DeliveryTimeline({ points }: { points: TimelinePoint[] }) {
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        {SERIES.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={220}>
        <AreaChart data={points} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
          <defs>
            {SERIES.map((s) => (
              <linearGradient key={s.key} id={`tl-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={s.color} stopOpacity={0.28} />
                <stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="t"
            type="number"
            domain={["dataMin", "dataMax"]}
            tickFormatter={formatElapsed}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            minTickGap={24}
          />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={36} />
          <Tooltip
            labelFormatter={(t) => `${formatElapsed(Number(t))} after the first event`}
            cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }}
          />
          {SERIES.map((s) => (
            <Area
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              strokeWidth={1.75}
              fill={`url(#tl-${s.key})`}
              isAnimationActive={false}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
