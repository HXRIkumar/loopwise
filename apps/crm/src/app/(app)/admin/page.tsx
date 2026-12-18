import { redirect } from "next/navigation";
import { Users, IndianRupee, AlertTriangle, Send, TrendingUp, Trophy, LineChart } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { getSession } from "@/lib/session";
import { getDataScope } from "@/lib/scope";
import { Card, CardContent } from "@/components/ui/card";
import { Stat } from "@/components/ui/stat";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { inr } from "@/lib/utils";
import { getAdminRollup } from "@/lib/admin/rollup-data";
import { overallFunnel } from "@/lib/analytics";
import { FUNNEL_STAGES, COMM_STATUS_LABEL } from "@/lib/display";

export const dynamic = "force-dynamic";

// Queued → Converted: neutral for queued, then the shared single-hue ramp, green for conversion.
const FUNNEL_RAMP = [
  "var(--muted-foreground)",
  "var(--funnel-1)",
  "var(--funnel-2)",
  "var(--funnel-3)",
  "var(--funnel-4)",
  "var(--funnel-5)",
  "var(--funnel-convert)",
];

export default async function AdminPage() {
  // Admin-only (server-enforced). Employees never see this page.
  if (!getDataScope(await getSession()).isAdmin) redirect("/");

  const [{ employees, totals, forecast }, funnel] = await Promise.all([getAdminRollup(), overallFunnel()]);
  const stageCount = (s: (typeof FUNNEL_STAGES)[number]) => (funnel as unknown as Record<string, number>)[s.toLowerCase()] ?? 0;
  const maxRev = Math.max(1, ...employees.map((e) => e.attributedRevenue));
  const maxStage = Math.max(1, ...FUNNEL_STAGES.map(stageCount));
  // Manager highlights — derived from the per-employee rollup.
  const topPerformer = employees[0]; // already sorted by attributed revenue desc
  const needsAttention = employees.length ? [...employees].sort((a, b) => b.atRisk - a.atRisk)[0] : undefined;

  return (
    <div>
      <PageHeader
        eyebrow="Admin only"
        title="Company overview"
        description="Totals across the team, per-employee performance, the company funnel and the churn forecast."
      />

      <div className="space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        {/* Company totals */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
          <Stat icon={Users} label="Customers" value={totals.customers} />
          <Stat icon={IndianRupee} label="Lifetime value" value={inr(totals.totalLtv)} />
          <Stat icon={IndianRupee} label="Attributed revenue" value={inr(totals.attributedRevenue)} tone="success" />
          <Stat icon={AlertTriangle} label="At-risk customers" value={totals.atRisk} />
          <Stat icon={Send} label="Campaigns" value={totals.campaigns} className="col-span-2 lg:col-span-1" />
        </div>

        {/* Manager highlights — who's leading, who needs attention, team-attributed revenue. */}
        <div className="grid gap-3 sm:gap-4 lg:grid-cols-3">
          <Card>
            <CardContent className="flex items-center gap-3 p-4 sm:p-5">
              <div className="rounded-lg bg-success/10 p-2.5 text-success"><Trophy className="h-5 w-5" /></div>
              <div className="min-w-0">
                <div className="eyebrow">Top performer</div>
                <div className="truncate font-semibold">{topPerformer ? topPerformer.name : "—"}</div>
                <div className="text-xs text-muted-foreground">
                  {topPerformer ? `${inr(topPerformer.attributedRevenue)} attributed` : "no data yet"}
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center gap-3 p-4 sm:p-5">
              <div className="rounded-lg bg-destructive/10 p-2.5 text-destructive"><AlertTriangle className="h-5 w-5" /></div>
              <div className="min-w-0">
                <div className="eyebrow">Needs attention</div>
                <div className="truncate font-semibold">{needsAttention && needsAttention.atRisk > 0 ? needsAttention.name : "All clear"}</div>
                <div className="text-xs text-muted-foreground">
                  {needsAttention && needsAttention.atRisk > 0 ? `${needsAttention.atRisk} at-risk customers` : "no high-risk concentration"}
                </div>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="flex items-center gap-3 p-4 sm:p-5">
              <div className="rounded-lg bg-primary/10 p-2.5 text-primary"><IndianRupee className="h-5 w-5" /></div>
              <div className="min-w-0">
                <div className="eyebrow">Team attributed revenue</div>
                <div className="truncate text-xl font-semibold tabular-nums">{inr(totals.attributedRevenue)}</div>
                <div className="text-xs text-muted-foreground">across {employees.length} employees</div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Admin-only forecast (heuristic) */}
        <Card>
          <CardContent className="p-4 sm:p-6">
            <h2 className="mb-1 flex flex-wrap items-center gap-2 text-sm font-semibold tracking-[-0.01em]">
              <LineChart className="h-4 w-4 text-primary" /> Forecast
              <span className="text-xs font-normal text-muted-foreground">heuristic, from live RFM scores · admin-only</span>
            </h2>
            <div className="mt-3 grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div>
                <div className="text-2xl font-semibold tabular-nums text-destructive">{inr(forecast.atRiskRevenue)}</div>
                <div className="text-xs text-muted-foreground">Revenue at risk (churn)</div>
              </div>
              <div>
                <div className="text-2xl font-semibold tabular-nums">{forecast.atRiskCustomers}</div>
                <div className="text-xs text-muted-foreground">Customers at high churn risk</div>
              </div>
              <div>
                <div className="text-2xl font-semibold tabular-nums text-primary">{forecast.expectedConversions}</div>
                <div className="text-xs text-muted-foreground">Expected next-purchase conversions</div>
              </div>
              <div>
                <div className="text-2xl font-semibold tabular-nums">{forecast.highIntent}</div>
                <div className="text-xs text-muted-foreground">High-intent customers</div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Per-employee leaderboard */}
        <Card>
          <CardContent className="p-4 sm:p-6">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold tracking-[-0.01em]">
              <Trophy className="h-4 w-4 text-primary" /> Employee leaderboard
            </h2>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead className="text-right">Customers</TableHead>
                    <TableHead className="text-right">Campaigns</TableHead>
                    <TableHead className="text-right">At-risk</TableHead>
                    <TableHead>Attributed revenue</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {employees.map((e) => (
                    <TableRow key={e.userId}>
                      <TableCell>
                        <div className="font-medium">{e.name}</div>
                        <div className="text-xs text-muted-foreground">{e.email}</div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{e.customers}</TableCell>
                      <TableCell className="text-right tabular-nums">{e.campaigns}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {e.atRisk > 0 ? <span className="font-medium text-destructive">{e.atRisk}</span> : e.atRisk}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/[0.06]">
                            <div className="h-full rounded-full bg-primary" style={{ width: `${(e.attributedRevenue / maxRev) * 100}%` }} />
                          </div>
                          <span className="w-24 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{inr(e.attributedRevenue)}</span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {employees.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                        No employees yet. Seed the demo users and run the ownership backfill to see per-employee numbers.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        {/* Company funnel */}
        <Card>
          <CardContent className="p-4 sm:p-6">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold tracking-[-0.01em]">
              <TrendingUp className="h-4 w-4 text-primary" /> Company funnel
            </h2>
            <ol className="space-y-2">
              {FUNNEL_STAGES.map((s, i) => {
                const n = stageCount(s);
                const pct = (n / maxStage) * 100;
                return (
                  <li key={s} className="grid grid-cols-[5rem_minmax(0,1fr)_3.5rem] items-center gap-3">
                    <div className="text-[13px] text-muted-foreground">{COMM_STATUS_LABEL[s]}</div>
                    <div className="h-6 min-w-0 overflow-hidden rounded-md bg-foreground/[0.04]">
                      <div
                        className="h-full rounded-md"
                        style={{ width: `${n > 0 ? Math.max(1.5, pct) : 0}%`, background: FUNNEL_RAMP[i] }}
                      />
                    </div>
                    <div className="text-right text-[13px] font-medium tabular-nums">{n.toLocaleString("en-IN")}</div>
                  </li>
                );
              })}
            </ol>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
