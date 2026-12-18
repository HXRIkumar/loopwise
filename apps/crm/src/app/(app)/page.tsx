import Link from "next/link";
import { Users, IndianRupee, MoonStar, ShoppingBag, ArrowRight, Zap, Plus, Sparkles, Radio } from "lucide-react";
import type { CampaignStatus, CommStatus } from "@prisma/client";
import { OpportunityCard } from "@/components/opportunity-card";
import { TriggerCard } from "@/components/trigger-card";
import { SectionHeader } from "@/components/section-header";
import { PageHeader } from "@/components/page-header";
import { PERSONA_DOT } from "@/components/badges";
import { LoopOverview } from "@/components/campaign-lifecycle";
import { EventFeed, SendsTable, FunnelLegend, type FeedEvent, type SendRow } from "@/components/delivery-activity";
import { timeAgo } from "@/components/format-time";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Stat } from "@/components/ui/stat";
import { PERSONA_LABEL, PERSONAS } from "@/lib/display";
import { inr } from "@/lib/utils";
import { prisma } from "@/lib/prisma";
import { cumulativeFunnel, type StatusCounts } from "@/lib/funnel-math";
import { getOpportunities } from "@/lib/opportunities-data";
import { selectDashboardOpportunities } from "@/lib/opportunities";
import { getTriggers } from "@/lib/triggers/rules-data";
import { loadCustomers } from "@/lib/customers/load";
import { getSession } from "@/lib/session";
import { getDataScope, scopeFilter } from "@/lib/scope";

export const dynamic = "force-dynamic";

/** Campaigns in scope + their real delivery activity (Communication / CommunicationEvent rows). */
async function getCampaignActivity(scope: ReturnType<typeof getDataScope>) {
  const all = await prisma.campaign.findMany({
    select: { id: true, name: true, status: true, channel: true, ownerId: true },
    orderBy: { createdAt: "desc" },
  });
  const campaigns = scopeFilter(scope, all);
  const ids = campaigns.map((c) => c.id);
  const inScope = { campaignId: { in: ids } };

  const [byStatus, lastComm, events, attributed] = await Promise.all([
    prisma.communication.groupBy({ by: ["campaignId", "status"], where: inScope, _count: true }),
    prisma.communication.groupBy({ by: ["campaignId"], where: inScope, _max: { createdAt: true } }),
    prisma.communicationEvent.findMany({
      where: { communication: inScope },
      orderBy: { occurredAt: "desc" },
      take: 7,
      select: {
        id: true,
        type: true,
        occurredAt: true,
        communication: {
          select: {
            channel: true,
            campaignId: true,
            campaign: { select: { name: true } },
            customer: { select: { id: true, name: true } },
          },
        },
      },
    }),
    prisma.order.aggregate({
      where: { attributedCommunication: inScope },
      _sum: { amount: true },
      _count: true,
    }),
  ]);

  const counts = new Map<string, StatusCounts>();
  for (const g of byStatus) {
    const m = counts.get(g.campaignId) ?? {};
    m[g.status as CommStatus] = g._count;
    counts.set(g.campaignId, m);
  }
  const last = new Map(lastComm.map((l) => [l.campaignId, l._max.createdAt]));

  const sends: SendRow[] = campaigns
    .filter((c) => counts.has(c.id))
    .map((c) => {
      const f = cumulativeFunnel(counts.get(c.id)!);
      return { id: c.id, name: c.name, channel: c.channel, ...f, lastAt: last.get(c.id) ?? null };
    })
    .sort((a, b) => (b.lastAt?.getTime() ?? 0) - (a.lastAt?.getTime() ?? 0))
    .slice(0, 6);

  const feed: FeedEvent[] = events.map((e) => ({
    id: e.id,
    type: e.type,
    occurredAt: e.occurredAt,
    customerName: e.communication.customer.name,
    customerId: e.communication.customer.id,
    campaignName: e.communication.campaign.name,
    campaignId: e.communication.campaignId,
    channel: e.communication.channel,
  }));

  const stageCounts = { PROPOSED: 0, APPROVED: 0, SENDING: 0, COMPLETED: 0 };
  let failed = 0;
  for (const c of campaigns) {
    if (c.status === "FAILED") failed++;
    else stageCounts[c.status as Exclude<CampaignStatus, "FAILED">]++;
  }

  return {
    campaignCount: campaigns.length,
    stageCounts,
    failed,
    sends,
    feed,
    attributedRevenue: attributed._sum.amount ?? 0,
    attributedOrders: attributed._count,
  };
}

export default async function DashboardPage() {
  const session = await getSession();
  const scope = getDataScope(session);
  const [scopedCustomers, opportunities, triggers, activity] = await Promise.all([
    loadCustomers({}).then((all) => scopeFilter(scope, all)),
    getOpportunities().catch(() => []),
    getTriggers().catch(() => []),
    getCampaignActivity(scope),
  ]);
  const now = new Date();

  // Customer KPIs are scoped to the session (admin → all; employee → own) — computed in memory.
  const total = scopedCustomers.length;
  const totalLtv = scopedCustomers.reduce((s, c) => s + c.ltv, 0);
  const totalOrders = scopedCustomers.reduce((s, c) => s + c.totalOrders, 0);
  const dormant = scopedCustomers.filter((c) => c.persona === "DORMANT").length;
  const personaRows = PERSONAS.map((p) => {
    const rows = scopedCustomers.filter((c) => c.persona === p);
    return { persona: p, count: rows.length, ltv: rows.reduce((s, c) => s + c.ltv, 0) };
  });

  // ONE "Loop suggests" strip — top 1–2 actionable items (triggers first, then opportunities).
  const topTriggers = triggers.slice(0, 2);
  const dashOpps = selectDashboardOpportunities(opportunities, Math.max(0, 2 - topTriggers.length));
  const hasSuggestions = topTriggers.length + dashOpps.length > 0;

  const firstName = session?.name?.split(/\s+/)[0];
  const today = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Asia/Kolkata",
  }).format(now);
  const lastEvent = activity.feed[0]?.occurredAt ?? null;

  return (
    <div>
      <PageHeader
        eyebrow={today}
        title={firstName ? `Welcome back, ${firstName}` : "Dashboard"}
        description={`Loop is watching ${total} customers and ${activity.campaignCount} campaigns. Here's what needs you.`}
      >
        <Button asChild variant="outline">
          <Link href="/campaigns/new">
            <Plus /> New campaign
          </Link>
        </Button>
        <Button asChild>
          <Link href="/loop">
            <Sparkles /> Ask Loop
          </Link>
        </Button>
      </PageHeader>

      <div className="space-y-8 px-4 py-6 sm:px-8 sm:py-8">
        {/* Loop suggests — a human approves; nothing auto-sends. */}
        <section className="space-y-3">
          <SectionHeader
            icon={Zap}
            title="Loop suggests"
            hint="You approve before anything sends."
            action={
              <Link
                href="/opportunities"
                className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                All opportunities <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {hasSuggestions ? (
            <div className="grid gap-4 md:grid-cols-2">
              {topTriggers.map((t) => (
                <TriggerCard key={t.id} t={t} />
              ))}
              {dashOpps.map((o) => (
                <OpportunityCard key={o.id} o={o} />
              ))}
            </div>
          ) : (
            <Card className="p-5 text-sm text-muted-foreground">
              You&apos;re all caught up. Loop will surface new suggestions as customer behaviour changes.
            </Card>
          )}
        </section>

        <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4" aria-label="Key numbers">
          <Stat icon={Users} label="Customers" value={total.toLocaleString("en-IN")} hint={`${PERSONAS.length} personas`} />
          <Stat
            icon={IndianRupee}
            label="Lifetime value"
            value={inr(totalLtv)}
            hint={total ? `${inr(totalLtv / total)} per customer` : undefined}
          />
          <Stat
            icon={ShoppingBag}
            label="Orders"
            value={totalOrders.toLocaleString("en-IN")}
            hint={totalOrders ? `${inr(totalLtv / totalOrders)} average order` : undefined}
          />
          <Stat
            icon={MoonStar}
            label="Dormant"
            value={dormant}
            hint={total ? `${Math.round((dormant / total) * 100)}% of base · win-back candidates` : "win-back candidates"}
          />
        </section>

        <section className="grid gap-4 lg:grid-cols-5">
          {/* The campaign loop — real counts per lifecycle stage */}
          <Card className="p-5 sm:p-6 lg:col-span-3">
            <SectionHeader
              title="Campaign loop"
              hint="Where every campaign sits right now"
              action={
                <Link
                  href="/campaigns"
                  className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  Campaigns <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              }
            />
            <div className="mt-6">
              <LoopOverview counts={activity.stageCounts} failed={activity.failed} />
            </div>
            <div className="mt-5 grid grid-cols-2 gap-4 border-t pt-4">
              <div>
                <div className="eyebrow">Attributed revenue</div>
                <div className="mt-1 text-lg font-semibold tabular-nums text-success">
                  {inr(activity.attributedRevenue)}
                </div>
              </div>
              <div>
                <div className="eyebrow">Attributed orders</div>
                <div className="mt-1 text-lg font-semibold tabular-nums">{activity.attributedOrders}</div>
              </div>
            </div>
          </Card>

          {/* Persona mix — one composition bar + the numbers behind it */}
          <Card className="p-5 sm:p-6 lg:col-span-2">
            <SectionHeader
              title="Persona mix"
              hint={`${total} customers`}
              action={
                <Link
                  href="/customers"
                  className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  Customers <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              }
            />
            <div className={`mt-5 flex h-2.5 gap-0.5 overflow-hidden rounded-full ${total === 0 ? "bg-foreground/[0.06]" : ""}`} role="img" aria-label="Customers by persona">
              {personaRows
                .filter((r) => r.count > 0)
                .map((r) => (
                  <span key={r.persona} className={PERSONA_DOT[r.persona]} style={{ flexGrow: r.count }} />
                ))}
            </div>
            <ul className="mt-4 divide-y">
              {personaRows.map((r) => (
                <li key={r.persona}>
                  <Link
                    href={`/customers?persona=${r.persona}`}
                    className="flex items-center gap-3 py-2 text-[13px] hover:text-primary"
                  >
                    <span className={`h-2 w-2 shrink-0 rounded-full ${PERSONA_DOT[r.persona]}`} />
                    <span className="flex-1 truncate">{PERSONA_LABEL[r.persona]}</span>
                    <span className="w-10 text-right font-medium tabular-nums">{r.count}</span>
                    <span className="w-10 text-right font-mono text-[11px] text-muted-foreground">
                      {total ? Math.round((r.count / total) * 100) : 0}%
                    </span>
                    <span className="hidden w-24 text-right tabular-nums text-muted-foreground sm:block">
                      {inr(r.ltv)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </section>

        {/* Delivery activity — real Communication + CommunicationEvent rows */}
        <section className="space-y-3">
          <SectionHeader
            icon={Radio}
            title="Delivery activity"
            hint={
              lastEvent
                ? `Last event ${timeAgo(lastEvent, now.getTime())} · reported by the channel service`
                : "Fire a campaign to see deliveries here"
            }
          />
          {activity.sends.length === 0 ? (
            <Card className="flex flex-col items-center gap-2 px-6 py-12 text-center">
              <Radio className="h-5 w-5 text-muted-foreground" />
              <p className="text-sm font-medium">No deliveries yet</p>
              <p className="max-w-sm text-sm text-muted-foreground">
                When a campaign fires, every send, open, click and conversion the channel service reports shows up
                here in order.
              </p>
              <Button asChild variant="outline" size="sm" className="mt-2">
                <Link href="/campaigns">Open campaigns</Link>
              </Button>
            </Card>
          ) : (
            <div className="grid gap-4 lg:grid-cols-5">
              <Card className="p-5 sm:p-6 lg:col-span-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold">Recent sends</h3>
                  <FunnelLegend />
                </div>
                <SendsTable rows={activity.sends} now={now.getTime()} />
              </Card>
              <Card className="p-5 sm:p-6 lg:col-span-2">
                <h3 className="mb-2 text-[13px] font-semibold">Event stream</h3>
                <EventFeed events={activity.feed} now={now.getTime()} />
              </Card>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
