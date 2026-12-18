import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Users, Sparkles, Wrench, Target, Radio, Activity } from "lucide-react";
import type { CampaignStatus, Channel } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { canAccess } from "@/lib/scope-guard";
import { unsentCount } from "@/lib/campaigns";
import { PageHeader } from "@/components/page-header";
import { CampaignStatusBadge, ChannelBadge } from "@/components/badges";
import { CampaignActions } from "@/components/campaign-actions";
import { CampaignFunnel } from "@/components/campaign-funnel";
import { CampaignSummary } from "@/components/campaign-summary";
import { LifecycleTrack } from "@/components/campaign-lifecycle";
import { EventFeed, type FeedEvent } from "@/components/delivery-activity";
import { DeliveryTimeline, type TimelinePoint } from "@/components/delivery-timeline";
import { formatElapsed } from "@/components/format-time";
import { AgentTrace } from "@/components/agent-trace";
import { Card } from "@/components/ui/card";
import { SegmentFilterSchema, describeFilter } from "@/lib/segment";
import { renderMessage } from "@/lib/render";
import { CHANNEL_LABEL } from "@/lib/display";
import { inr } from "@/lib/utils";
import type { AgentTrace as Trace } from "@/lib/agent/trace";

export const dynamic = "force-dynamic";

type Reasoning = { summary?: string; dataPoints?: string[] } | null;
type Impact = Record<string, number | string> | null;

const stamp = (d: Date) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata",
  }).format(d);

// Bucket sizes for the timeline (ms), so a run that settled in 8 s and one that took 2 days both
// read as ~40 points.
const STEPS = [100, 250, 500, 1e3, 2e3, 5e3, 1e4, 3e4, 6e4, 3e5, 6e5, 18e5, 36e5, 216e5, 432e5, 864e5];

type EventRow = { type: string; occurredAt: Date };

/** Cumulative count of messages at each stage over time, from the campaign's real events. */
function buildTimeline(events: EventRow[]): TimelinePoint[] {
  if (events.length === 0) return [];
  const t0 = events[0].occurredAt.getTime();
  const span = events[events.length - 1].occurredAt.getTime() - t0;
  const step = STEPS.find((s) => span / s <= 48) ?? STEPS[STEPS.length - 1];
  const n = Math.max(1, Math.ceil(span / step));
  const keyOf: Record<string, keyof Omit<TimelinePoint, "t"> | undefined> = {
    SENT: "sent",
    DELIVERED: "delivered",
    OPENED: "opened",
    CLICKED: "clicked",
    CONVERTED: "converted",
  };
  const acc = { sent: 0, delivered: 0, opened: 0, clicked: 0, converted: 0 };
  const points: TimelinePoint[] = [{ t: 0, ...acc }];
  let i = 0;
  for (let b = 1; b <= n; b++) {
    const edge = t0 + b * step;
    while (i < events.length && events[i].occurredAt.getTime() <= edge) {
      const k = keyOf[events[i].type];
      if (k) acc[k]++;
      i++;
    }
    points.push({ t: Math.min(b * step, span), ...acc });
  }
  return points;
}

function humanizeKey(k: string) {
  const s = k.replace(/^expected/i, "").replace(/([A-Z])/g, " $1").replace(/_/g, " ").trim().toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="eyebrow">{label}</dt>
      <dd className="mt-1 truncate text-[13px] font-medium">{children}</dd>
    </div>
  );
}

function MessageBubble({ channel, text }: { channel: Channel; text: string }) {
  if (channel === "EMAIL") {
    return (
      <div className="overflow-hidden rounded-lg border bg-card">
        <div className="border-b bg-muted/60 px-4 py-2 font-mono text-[10.5px] text-muted-foreground">
          From StyleArc · to Aarav Sharma
        </div>
        <p className="px-4 py-4 text-sm leading-relaxed">{text}</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl bg-muted/70 p-4">
      <div className="max-w-md rounded-2xl rounded-tl-md border bg-card px-4 py-3 text-sm leading-relaxed shadow-xs">
        <div className="mb-1 text-[11px] font-semibold text-primary">StyleArc · {CHANNEL_LABEL[channel]}</div>
        {text}
      </div>
    </div>
  );
}

export default async function CampaignDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const campaign = await prisma.campaign.findUnique({ where: { id } });
  // employees only open campaigns they own (out of scope reads as not found)
  if (!campaign || !(await canAccess("campaign", id))) notFound();

  // a partly-sent campaign stays SENDING: offer to resume what never reached the delivery service
  const unsent = campaign.status === "SENDING" ? await unsentCount(campaign.id).catch(() => 0) : 0;

  const parsedFilter = SegmentFilterSchema.safeParse(campaign.segmentSnapshotJson);
  const filterDesc = parsedFilter.success ? describeFilter(parsedFilter.data) : "Custom audience";
  const preview = renderMessage(campaign.messageTemplate, {
    name: "Aarav Sharma",
    persona: "Dormant",
    offer: campaign.offer,
  });
  const reasoning = (campaign.reasoningJson as Reasoning) ?? null;
  const impact = (campaign.expectedImpactJson as Impact) ?? null;
  const status: CampaignStatus = campaign.status;
  const preFire = status === "PROPOSED" || status === "APPROVED";

  // The Agent Activity Trace that produced this proposal (if it came from Loop), plus the campaign's
  // real delivery history — every lifecycle event the channel service reported.
  const [agentRun, firstComm, events, recent, attribution] = await Promise.all([
    prisma.agentRun.findFirst({
      where: { campaignId: id },
      orderBy: { createdAt: "desc" },
      select: { traceJson: true },
    }),
    prisma.communication.findFirst({
      where: { campaignId: id },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true },
    }),
    preFire
      ? Promise.resolve([] as EventRow[])
      : prisma.communicationEvent.findMany({
          where: { communication: { campaignId: id } },
          orderBy: { occurredAt: "asc" },
          select: { type: true, occurredAt: true },
          take: 50_000,
        }),
    preFire
      ? Promise.resolve([])
      : prisma.communicationEvent.findMany({
          where: { communication: { campaignId: id } },
          orderBy: { occurredAt: "desc" },
          take: 8,
          select: {
            id: true,
            type: true,
            occurredAt: true,
            communication: { select: { channel: true, customer: { select: { id: true, name: true } } } },
          },
        }),
    preFire
      ? Promise.resolve(null)
      : Promise.all([
          prisma.order.aggregate({ where: { attributedCommunication: { campaignId: id } }, _sum: { amount: true } }),
          prisma.communication.count({ where: { campaignId: id, status: "CONVERTED" } }),
        ]),
  ]);
  const trace = (agentRun?.traceJson as Trace | null) ?? null;
  const now = new Date().getTime();

  const timeline = buildTimeline(events);
  const firstEvent = events[0]?.occurredAt ?? null;
  const lastEvent = events[events.length - 1]?.occurredAt ?? null;
  const settleMs = firstEvent && lastEvent ? lastEvent.getTime() - firstEvent.getTime() : null;

  const feed: FeedEvent[] = recent.map((e) => ({
    id: e.id,
    type: e.type,
    occurredAt: e.occurredAt,
    customerName: e.communication.customer.name,
    customerId: e.communication.customer.id,
    campaignName: campaign.name,
    campaignId: campaign.id,
    channel: e.communication.channel,
  }));

  const actual: Record<string, number> = attribution
    ? { revenue: attribution[0]._sum.amount ?? 0, conversions: attribution[1] }
    : {};
  const actualFor = (key: string) =>
    /revenue/i.test(key) ? actual.revenue : /conver/i.test(key) ? actual.conversions : undefined;
  const fmtImpact = (key: string, v: number | string) =>
    typeof v === "number" && /revenue/i.test(key) ? inr(v) : String(v);

  return (
    <div>
      <PageHeader
        eyebrow={
          <>
            <Link href="/campaigns" className="hover:text-foreground">
              Campaigns
            </Link>
            <ChevronRight className="h-3 w-3" />
            <span>{CHANNEL_LABEL[campaign.channel]} campaign</span>
          </>
        }
        title={campaign.name}
        description={campaign.goal}
      >
        <CampaignStatusBadge status={status} />
        <CampaignActions id={campaign.id} status={status} unsent={unsent} />
      </PageHeader>

      <div className="space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        {/* Lifecycle — where this campaign is on the loop, with the real timestamps we have */}
        <Card className="p-5 sm:p-6">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-center">
            <LifecycleTrack
              status={status}
              times={{
                PROPOSED: stamp(campaign.createdAt),
                ...(firstComm ? { SENDING: `Fired ${stamp(firstComm.createdAt)}` } : {}),
                ...(status === "COMPLETED" && lastEvent ? { COMPLETED: `Settled ${stamp(lastEvent)}` } : {}),
              }}
            />
            <dl className="grid grid-cols-3 gap-4 border-t pt-5 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
              <Fact label="Channel">
                <ChannelBadge channel={campaign.channel} />
              </Fact>
              <Fact label="Audience">{campaign.audienceSize.toLocaleString("en-IN")} customers</Fact>
              <Fact label="Offer">{campaign.offer ?? "None"}</Fact>
            </dl>
          </div>
        </Card>

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="min-w-0 space-y-6 lg:col-span-2">
            {preFire ? (
              <Card className="flex items-start gap-3 border-primary/25 bg-primary/[0.03] p-5 sm:p-6">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Sparkles className="h-4 w-4" />
                </span>
                <div className="text-sm">
                  <p className="font-semibold">
                    {status === "PROPOSED" ? "Next: approve this campaign" : "Next: fire to start delivery"}
                  </p>
                  <p className="mt-1 leading-relaxed text-muted-foreground">
                    {status === "PROPOSED"
                      ? "Nothing has been sent. Approving unlocks firing; you can still review the message and reasoning first."
                      : `Fire campaign (top right) sends to ${campaign.audienceSize} customers. The funnel, timeline and event log below fill in live as the channel service reports back.`}
                  </p>
                </div>
              </Card>
            ) : (
              <>
                <Card className="p-5 sm:p-6">
                  <CampaignFunnel campaignId={campaign.id} />
                </Card>

                <Card className="p-5 sm:p-6">
                  <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="flex items-center gap-2 text-sm font-semibold tracking-[-0.01em]">
                        <Activity className="h-4 w-4 text-primary" /> Delivery timeline
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        Messages reaching each stage over time, from {events.length.toLocaleString("en-IN")} channel
                        events.
                      </p>
                    </div>
                    {settleMs !== null && (
                      <span className="rounded-md border bg-muted px-2 py-1 font-mono text-[10.5px] text-muted-foreground">
                        settled in {formatElapsed(settleMs).slice(1)}
                      </span>
                    )}
                  </div>
                  {timeline.length > 1 ? (
                    <DeliveryTimeline points={timeline} />
                  ) : (
                    <p className="py-10 text-center text-sm text-muted-foreground">
                      Waiting for the first delivery event from the channel service.
                    </p>
                  )}
                </Card>
              </>
            )}

            <Card className="p-5 sm:p-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold tracking-[-0.01em]">Message</h2>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Users className="h-3.5 w-3.5" />
                  {campaign.audienceSize} customers · {filterDesc}
                </span>
              </div>
              <MessageBubble channel={campaign.channel} text={preview} />
              <p className="mt-2 font-mono text-[10.5px] text-muted-foreground">
                Preview rendered for a sample customer. Placeholders fill per recipient.
              </p>
            </Card>
          </div>

          {/* The explainable proposal — why the agent (or marketer) chose this, and what came of it */}
          <div className="min-w-0 space-y-6">
            {status === "COMPLETED" && <CampaignSummary campaignId={campaign.id} />}

            {(reasoning?.summary || (reasoning?.dataPoints?.length ?? 0) > 0) && (
              <Card className="p-5 sm:p-6">
                <h2 className="flex items-center gap-2 text-sm font-semibold tracking-[-0.01em]">
                  <Sparkles className="h-4 w-4 text-primary" /> Why this campaign
                </h2>
                {reasoning?.summary && <p className="mt-3 text-sm leading-relaxed">{reasoning.summary}</p>}
                {reasoning?.dataPoints && reasoning.dataPoints.length > 0 && (
                  <ul className="mt-4 space-y-2 border-t pt-4">
                    {reasoning.dataPoints.map((d, i) => (
                      <li key={i} className="flex gap-2.5 text-[13px] text-muted-foreground">
                        <span aria-hidden className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-primary" />
                        {d}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            )}

            {impact && Object.keys(impact).length > 0 && (
              <Card className="p-5 sm:p-6">
                <h2 className="flex items-center gap-2 text-sm font-semibold tracking-[-0.01em]">
                  <Target className="h-4 w-4 text-primary" /> {preFire ? "Expected impact" : "Expected vs actual"}
                </h2>
                <table className="mt-3 w-full text-[13px]">
                  {!preFire && (
                    <thead>
                      <tr className="eyebrow text-left">
                        <th className="pb-2 font-medium"> </th>
                        <th className="pb-2 text-right font-medium">Expected</th>
                        <th className="pb-2 text-right font-medium">Actual</th>
                      </tr>
                    </thead>
                  )}
                  <tbody className="divide-y">
                    {Object.entries(impact).map(([k, v]) => {
                      const a = preFire ? undefined : actualFor(k);
                      return (
                        <tr key={k}>
                          <td className="py-2 text-muted-foreground">{humanizeKey(k)}</td>
                          <td className="py-2 text-right font-medium tabular-nums">{fmtImpact(k, v)}</td>
                          {!preFire && (
                            <td className="py-2 text-right font-semibold tabular-nums">
                              {a === undefined ? "—" : fmtImpact(k, a)}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </Card>
            )}

            {!preFire && feed.length > 0 && (
              <Card className="p-5 sm:p-6">
                <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold tracking-[-0.01em]">
                  <Radio className="h-4 w-4 text-primary" /> Latest events
                </h2>
                <EventFeed events={feed} now={now} />
              </Card>
            )}

            {/* exactly how Loop reached this proposal — the full ordered trace, re-openable */}
            {trace && trace.length > 0 && (
              <section className="space-y-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold tracking-[-0.01em]">
                  <Wrench className="h-4 w-4 text-primary" /> How Loop reached this
                </h2>
                <AgentTrace entries={trace} defaultOpen={false} />
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
