import Link from "next/link";
import {
  Users,
  IndianRupee,
  MoonStar,
  ShoppingBag,
  ArrowRight,
  Sparkles,
  AlertTriangle,
  TrendingUp,
} from "lucide-react";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/page-header";
import { CapabilityHero } from "@/components/capability-hero";
import { OpportunityCard } from "@/components/opportunity-card";
import { TriggerCard } from "@/components/trigger-card";
import { PageHint } from "@/components/page-hint";
import { Card, CardContent } from "@/components/ui/card";
import { GitHubCalendar } from "@/components/ui/git-hub-calendar";
import { PERSONA_LABEL, PERSONAS } from "@/lib/display";
import { inr } from "@/lib/utils";
import { getOpportunities } from "@/lib/opportunities-data";
import { selectDashboardOpportunities } from "@/lib/opportunities";
import { getRiskSummary } from "@/lib/predict/score-data";
import { getTriggers } from "@/lib/triggers/rules-data";
import { getDeliveryActivity } from "@/lib/activity-data";

export const dynamic = "force-dynamic";

function Kpi({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Card>
      <CardContent className="p-4 sm:p-5">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Icon className="h-4 w-4" />
          <span className="text-xs uppercase tracking-wide">{label}</span>
        </div>
        <div className="mt-2 break-words text-xl font-semibold tabular-nums sm:text-2xl">{value}</div>
        {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  );
}

export default async function DashboardPage() {
  const [total, agg, dormant, personaCounts, opportunities, risk, triggers, activity] = await Promise.all([
    prisma.customer.count(),
    prisma.customer.aggregate({ _sum: { ltv: true, totalOrders: true } }),
    prisma.customer.count({ where: { persona: "DORMANT" } }),
    prisma.customer.groupBy({ by: ["persona"], _count: true, _sum: { ltv: true } }),
    getOpportunities().catch(() => []),
    getRiskSummary().catch(() => null),
    getTriggers().catch(() => []),
    getDeliveryActivity().catch(() => []),
  ]);

  const totalLtv = agg._sum.ltv ?? 0;
  const totalOrders = agg._sum.totalOrders ?? 0;
  // A2: surface only the freshest 1–2 OPEN opportunities on the dashboard (compact strip).
  const dashOpps = selectDashboardOpportunities(opportunities, 2);
  const countByPersona = new Map(personaCounts.map((p) => [p.persona, p._count]));
  const ltvByPersona = new Map(personaCounts.map((p) => [p.persona, p._sum.ltv ?? 0]));
  const maxCount = Math.max(1, ...personaCounts.map((p) => p._count));

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="StyleArc at a glance. Head to Loop to let the agent surface opportunities."
      />

      <div className="space-y-6 p-4 sm:p-8">
        <PageHint pageKey="dashboard">
          Tip: click <strong>Ask Loop</strong> on an opportunity and the agent proposes a full campaign.
        </PageHint>

        {/* First-load capability hero + guided tour (Feature 2): announces the AI product and
            drives discovery of the agent and the Content Studio. Dismissible, never blocking. */}
        <CapabilityHero />

        {/* A2: a COMPACT strip of the 1–2 freshest OPEN opportunities — "act on this now". The full
            history (in-progress + addressed) lives on /opportunities so the dashboard isn't a wall. */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="h-4 w-4 text-primary" />
              An opportunity to act on now
            </div>
            <Link
              href="/opportunities"
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              Previously spotted <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {dashOpps.length === 0 ? (
            <Card>
              <CardContent className="p-5 text-sm text-muted-foreground">
                You&apos;re all caught up — Loop will surface new opportunities as customer behaviour
                changes.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {dashOpps.map((o) => (
                <OpportunityCard key={o.id} o={o} />
              ))}
            </div>
          )}
        </div>

        {/* Item 7: Loop autonomously DETECTS situations from real scores and PREPARES a proposal.
            "Review & propose" deep-links into the agent prefilled — a human approves. Never auto-sends. */}
        {triggers.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="h-4 w-4 text-primary" />
              Loop suggests
              <span className="text-xs font-normal text-muted-foreground">
                detected from live scores · you approve before anything sends
              </span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {triggers.map((t) => (
                <TriggerCard key={t.id} t={t} />
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <Kpi icon={Users} label="Customers" value={String(total)} />
          <Kpi icon={IndianRupee} label="Lifetime value" value={inr(totalLtv)} />
          <Kpi icon={ShoppingBag} label="Total orders" value={String(totalOrders)} />
          <Kpi
            icon={MoonStar}
            label="Dormant"
            value={String(dormant)}
            hint="win-back candidates"
          />
        </div>

        {/* Item 5: predictive signals — heuristic RFM scores over real customers. Each card deep-links
            to the matching /customers view. Counts are estimates from real data, not a trained model. */}
        {risk && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="h-4 w-4 text-primary" />
              Predictive signals
              <span className="text-xs font-normal text-muted-foreground">
                heuristic estimates from real RFM data
              </span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Link href="/customers?risk=high" className="group">
                <Card className="border-destructive/20 transition-colors group-hover:border-destructive/40">
                  <CardContent className="flex items-center gap-4 p-5">
                    <div className="rounded-lg bg-destructive/10 p-2.5 text-destructive">
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-2xl font-semibold tabular-nums">{risk.atRiskVips}</div>
                      <div className="text-sm text-muted-foreground">At-risk VIPs</div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                  </CardContent>
                </Card>
              </Link>
              <Link href="/customers?intent=high" className="group">
                <Card className="border-primary/20 transition-colors group-hover:border-primary/40">
                  <CardContent className="flex items-center gap-4 p-5">
                    <div className="rounded-lg bg-primary/10 p-2.5 text-primary">
                      <TrendingUp className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-2xl font-semibold tabular-nums">{risk.highIntent}</div>
                      <div className="text-sm text-muted-foreground">High-intent customers</div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                  </CardContent>
                </Card>
              </Link>
            </div>
          </div>
        )}

        <Card>
          <CardContent className="p-4 sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Persona distribution
              </h2>
              <Link
                href="/customers"
                className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
              >
                View customers <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="space-y-3">
              {PERSONAS.map((p) => {
                const count = countByPersona.get(p) ?? 0;
                return (
                  <div key={p} className="flex items-center gap-2 sm:gap-3">
                    <div className="w-24 shrink-0 truncate text-xs sm:w-32 sm:text-sm">{PERSONA_LABEL[p]}</div>
                    <div className="h-6 min-w-0 flex-1 overflow-hidden rounded-md bg-muted">
                      <div
                        className="flex h-full items-center justify-end rounded-md bg-primary/80 pr-2 text-[11px] font-medium text-primary-foreground"
                        style={{ width: `${(count / maxCount) * 100}%` }}
                      >
                        {count}
                      </div>
                    </div>
                    <div className="w-16 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground sm:w-28 sm:text-xs">
                      {inr(ltvByPersona.get(p) ?? 0)}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* C3: real Loop delivery cadence — communications/day over the last year (violet heatmap) */}
        <Card>
          <CardContent className="p-4 sm:p-6">
            <h2 className="mb-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              Delivery activity
            </h2>
            <div className="overflow-x-auto">
              <GitHubCalendar data={activity} />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
