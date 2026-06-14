import Link from "next/link";
import { Users, IndianRupee, MoonStar, ShoppingBag, ArrowRight, Zap } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { OpportunityCard } from "@/components/opportunity-card";
import { TriggerCard } from "@/components/trigger-card";
import { SectionHeader } from "@/components/section-header";
import { Card, CardContent } from "@/components/ui/card";
import { GitHubCalendar } from "@/components/ui/git-hub-calendar";
import { PERSONA_LABEL, PERSONAS } from "@/lib/display";
import { inr } from "@/lib/utils";
import { getOpportunities } from "@/lib/opportunities-data";
import { selectDashboardOpportunities } from "@/lib/opportunities";
import { getTriggers } from "@/lib/triggers/rules-data";
import { getDeliveryActivity } from "@/lib/activity-data";
import { loadCustomers } from "@/lib/customers/load";
import { getSession } from "@/lib/session";
import { getDataScope, scopeFilter } from "@/lib/scope";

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
  const scope = getDataScope(await getSession());
  const [scopedCustomers, opportunities, triggers, activity] = await Promise.all([
    loadCustomers({}).then((all) => scopeFilter(scope, all)),
    getOpportunities().catch(() => []),
    getTriggers().catch(() => []),
    getDeliveryActivity().catch(() => []),
  ]);

  // Customer KPIs are scoped to the session (admin → all; employee → own, once ownership lands in
  // Part C) — computed in memory. (Opportunities/triggers + delivery activity remain global for now.)
  const total = scopedCustomers.length;
  const totalLtv = scopedCustomers.reduce((s, c) => s + c.ltv, 0);
  const totalOrders = scopedCustomers.reduce((s, c) => s + c.totalOrders, 0);
  const dormant = scopedCustomers.filter((c) => c.persona === "DORMANT").length;
  const countByPersona = new Map(PERSONAS.map((p) => [p, scopedCustomers.filter((c) => c.persona === p).length]));
  const ltvByPersona = new Map(
    PERSONAS.map((p) => [p, scopedCustomers.filter((c) => c.persona === p).reduce((s, c) => s + c.ltv, 0)])
  );
  const maxCount = Math.max(1, ...countByPersona.values());

  // Part 1.4: ONE "Loop suggests" strip — top 1–2 actionable items (triggers first, then opportunities).
  const topTriggers = triggers.slice(0, 2);
  const dashOpps = selectDashboardOpportunities(opportunities, Math.max(0, 2 - topTriggers.length));
  const hasSuggestions = topTriggers.length + dashOpps.length > 0;

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="StyleArc at a glance. Head to Loop to let the agent surface opportunities."
      />

      <div className="space-y-6 p-4 sm:p-8">
        {/* Part 1.4: ONE compact "Loop suggests" strip (top 1–2 actionable items — triggers Loop
            prepared, then opportunities). A human approves; nothing auto-sends. Stats sit right below. */}
        <div className="space-y-3">
          <SectionHeader
            icon={Zap}
            title="Loop suggests"
            hint="you approve before anything sends"
            action={
              <Link
                href="/opportunities"
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
              >
                All opportunities <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            }
          />
          {hasSuggestions ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {topTriggers.map((t) => (
                <TriggerCard key={t.id} t={t} />
              ))}
              {dashOpps.map((o) => (
                <OpportunityCard key={o.id} o={o} />
              ))}
            </div>
          ) : (
            <Card>
              <CardContent className="p-5 text-sm text-muted-foreground">
                You&apos;re all caught up — Loop will surface new suggestions as customer behaviour changes.
              </CardContent>
            </Card>
          )}
        </div>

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
