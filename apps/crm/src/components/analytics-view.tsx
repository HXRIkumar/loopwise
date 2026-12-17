"use client";

import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Sparkles, IndianRupee, Target, Leaf, CheckCircle2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Stat } from "@/components/ui/stat";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ChannelBadge } from "@/components/badges";
import { inr } from "@/lib/utils";
import { CHANNEL_LABEL, CHANNEL_COLOR, PERSONA_LABEL } from "@/lib/display";
import type { ChannelStat, PersonaStat } from "@/lib/analytics";
import type { CumulativeFunnel, FunnelRates } from "@/lib/funnel-math";
import type { Channel, Persona } from "@prisma/client";

type Props = {
  channels: ChannelStat[];
  funnel: CumulativeFunnel & { rates: FunnelRates };
  personas: PersonaStat[];
  revenue: {
    attributedRevenue: number;
    organicRevenue: number;
    totalRevenue: number;
    attributedShare: number;
  };
  monthly: { month: string; attributed: number; organic: number }[];
  headline: string;
};

const shortInr = (n: number) =>
  n >= 100_000 ? `₹${(n / 100_000).toFixed(n >= 1_000_000 ? 0 : 1)}L` : n >= 1000 ? `₹${Math.round(n / 1000)}k` : `₹${n}`;

const PERSONA_COLOR: Record<Persona, string> = {
  HIGH_SPENDER: "var(--persona-high-spender)",
  DORMANT: "var(--persona-dormant)",
  NEW: "var(--persona-new)",
  DISCOUNT_HUNTER: "var(--persona-discount-hunter)",
  BRAND_LOYAL: "var(--persona-brand-loyal)",
};

const FUNNEL_COLOR = [
  "var(--funnel-1)",
  "var(--funnel-2)",
  "var(--funnel-3)",
  "var(--funnel-4)",
  "var(--funnel-5)",
  "var(--funnel-convert)",
];

const AXIS = { tickLine: false, axisLine: false } as const;

/** "2026-03" → "Mar '26" */
function monthLabel(m: string) {
  const [y, mo] = m.split("-").map(Number);
  if (!y || !mo) return m;
  const name = new Date(Date.UTC(y, mo - 1, 1)).toLocaleString("en-IN", { month: "short", timeZone: "UTC" });
  return `${name} '${String(y).slice(2)}`;
}

function Panel({
  title,
  subtitle,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={className}>
      <div className="p-5 sm:p-6">
        <div className="mb-5">
          <h3 className="text-sm font-semibold tracking-[-0.01em]">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {children}
      </div>
    </Card>
  );
}

function Legend({ items }: { items: { label: string; color: string; line?: boolean }[] }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          <span
            className={i.line ? "h-0.5 w-3 rounded-full" : "h-2 w-2 rounded-sm"}
            style={{ background: i.color }}
          />
          {i.label}
        </span>
      ))}
    </div>
  );
}

export function AnalyticsView({ channels, funnel, personas, revenue, monthly, headline }: Props) {
  const funnelData = [
    { stage: "Sent", count: funnel.sent },
    { stage: "Delivered", count: funnel.delivered },
    { stage: "Opened", count: funnel.opened },
    { stage: "Read", count: funnel.read },
    { stage: "Clicked", count: funnel.clicked },
    { stage: "Converted", count: funnel.converted },
  ];
  const channelData = channels.map((c) => ({
    channel: CHANNEL_LABEL[c.channel as Channel],
    raw: c.channel as Channel,
    convertRate: c.convertRate,
    attributedRevenue: c.attributedRevenue,
  }));
  const personaData = personas.map((p) => ({
    persona: PERSONA_LABEL[p.persona as Persona],
    raw: p.persona as Persona,
    customers: p.customers,
  }));
  const monthlyData = monthly.map((m) => ({ ...m, label: monthLabel(m.month) }));
  const hasSends = funnel.sent > 0;

  return (
    <div className="space-y-6">
      {/* learning-loop headline */}
      <Card className="relative overflow-hidden">
        <span aria-hidden className="absolute inset-y-0 left-0 w-0.5 bg-primary" />
        <div className="flex items-start gap-3 p-5 sm:items-center">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="eyebrow">What Loop has learned</div>
            <p className="mt-0.5 text-sm font-medium leading-relaxed">{headline}</p>
          </div>
        </div>
      </Card>

      {/* revenue split */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat icon={IndianRupee} label="Total revenue" value={inr(revenue.totalRevenue)} hint="All orders" />
        <Stat
          icon={Target}
          label="Attributed"
          value={inr(revenue.attributedRevenue)}
          tone="success"
          hint={`${revenue.attributedShare}% of revenue, from campaigns`}
        />
        <Stat icon={Leaf} label="Organic" value={inr(revenue.organicRevenue)} hint="No campaign touch" />
        <Stat
          icon={CheckCircle2}
          label="Converted messages"
          value={funnel.converted}
          hint={`${funnel.rates.convertRate}% of ${funnel.sent.toLocaleString("en-IN")} sent`}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* channel performance — the headline */}
        <Panel
          title="Channel performance"
          subtitle="Attributed revenue (bars) and convert rate (line) per channel, from the channel-aware pipeline."
        >
          {hasSends ? (
            <>
              <Legend
                items={[
                  { label: "Bars: attributed revenue, in the channel's colour", color: "var(--muted-foreground)" },
                  { label: "Line: convert rate", color: "var(--foreground)", line: true },
                ]}
              />
              <ResponsiveContainer width="100%" height={250}>
                <ComposedChart data={channelData} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="channel" {...AXIS} interval={0} />
                  <YAxis yAxisId="rev" tickFormatter={shortInr} width={48} {...AXIS} />
                  <YAxis yAxisId="rate" orientation="right" unit="%" width={36} {...AXIS} />
                  <Tooltip
                    cursor={{ fill: "var(--muted)" }}
                    formatter={(value, name) =>
                      name === "attributedRevenue"
                        ? [inr(Number(value)), "Attributed revenue"]
                        : [`${Number(value)}%`, "Convert rate"]
                    }
                  />
                  <Bar yAxisId="rev" dataKey="attributedRevenue" radius={[5, 5, 0, 0]} maxBarSize={56}>
                    {channelData.map((d) => (
                      <Cell key={d.raw} fill={CHANNEL_COLOR[d.raw]} />
                    ))}
                  </Bar>
                  <Line
                    yAxisId="rate"
                    dataKey="convertRate"
                    stroke="var(--foreground)"
                    strokeWidth={1.75}
                    dot={{ r: 3.5, fill: "var(--card)", strokeWidth: 1.75 }}
                    activeDot={{ r: 5 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </>
          ) : (
            <EmptyChart />
          )}
        </Panel>

        {/* overall funnel */}
        <Panel title="Delivery funnel" subtitle="Messages reaching each stage, across every fired campaign.">
          {hasSends ? (
            <ResponsiveContainer width="100%" height={274}>
              <BarChart data={funnelData} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" />
                <XAxis type="number" {...AXIS} allowDecimals={false} />
                <YAxis type="category" dataKey="stage" width={76} {...AXIS} />
                <Tooltip cursor={{ fill: "var(--muted)" }} formatter={(v) => [Number(v).toLocaleString("en-IN"), "Messages"]} />
                <Bar dataKey="count" radius={[0, 5, 5, 0]} maxBarSize={28}>
                  {funnelData.map((d, i) => (
                    <Cell key={d.stage} fill={FUNNEL_COLOR[i]} />
                  ))}
                  <LabelList
                    dataKey="count"
                    position="right"
                    className="fill-foreground text-[11px] font-medium tabular-nums"
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <EmptyChart />
          )}
        </Panel>

        {/* persona distribution */}
        <Panel title="Persona distribution" subtitle="Customers in each persona.">
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={personaData} layout="vertical" margin={{ top: 0, right: 28, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--border)" />
              <XAxis type="number" {...AXIS} allowDecimals={false} />
              <YAxis type="category" dataKey="persona" width={108} {...AXIS} />
              <Tooltip cursor={{ fill: "var(--muted)" }} formatter={(v) => [v, "Customers"]} />
              <Bar dataKey="customers" radius={[0, 5, 5, 0]} maxBarSize={26}>
                {personaData.map((d) => (
                  <Cell key={d.raw} fill={PERSONA_COLOR[d.raw]} />
                ))}
                <LabelList dataKey="customers" position="right" className="fill-foreground text-[11px] font-medium" />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </Panel>

        {/* revenue over time */}
        <Panel title="Revenue over time" subtitle="Monthly organic vs campaign-attributed revenue, last 12 months.">
          <Legend
            items={[
              { label: "Organic", color: "var(--chart-4)" },
              { label: "Attributed", color: "var(--primary)", line: true },
            ]}
          />
          <ResponsiveContainer width="100%" height={250}>
            <ComposedChart data={monthlyData} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="organic-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--chart-4)" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="var(--chart-4)" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
              <XAxis dataKey="label" {...AXIS} minTickGap={16} />
              <YAxis tickFormatter={shortInr} width={48} {...AXIS} />
              <Tooltip
                cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }}
                formatter={(value, name) => [inr(Number(value)), name]}
              />
              <Area
                type="monotone"
                dataKey="organic"
                name="Organic"
                stroke="var(--chart-4)"
                strokeWidth={1.75}
                fill="url(#organic-fill)"
              />
              <Line type="monotone" dataKey="attributed" name="Attributed" stroke="var(--primary)" strokeWidth={2} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </Panel>
      </div>

      {/* channel table — precise numbers */}
      <Panel title="Channel breakdown" subtitle="The exact numbers behind the charts.">
        <div className="-mx-5 -mb-5 overflow-x-auto border-t sm:-mx-6 sm:-mb-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="sm:pl-6">Channel</TableHead>
                <TableHead className="text-right">Sent</TableHead>
                <TableHead className="text-right">Delivered</TableHead>
                <TableHead className="text-right">Opened</TableHead>
                <TableHead className="text-right">Clicked</TableHead>
                <TableHead className="text-right">Convert</TableHead>
                <TableHead className="text-right sm:pr-6">Attributed</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {channels.map((c) => (
                <TableRow key={c.channel}>
                  <TableCell className="sm:pl-6">
                    <ChannelBadge channel={c.channel as Channel} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{c.sent}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.delivered}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.opened}</TableCell>
                  <TableCell className="text-right tabular-nums">{c.clicked}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{c.convertRate}%</TableCell>
                  <TableCell className="text-right tabular-nums sm:pr-6">{inr(c.attributedRevenue)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Panel>
    </div>
  );
}

function EmptyChart() {
  return (
    <div className="flex h-[250px] flex-col items-center justify-center gap-1 rounded-lg border border-dashed text-center">
      <p className="text-sm font-medium">No sends yet</p>
      <p className="text-xs text-muted-foreground">Fire a campaign and this fills in from real delivery events.</p>
    </div>
  );
}
