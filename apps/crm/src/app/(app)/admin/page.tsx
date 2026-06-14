import { redirect } from "next/navigation";
import { Users, IndianRupee, AlertTriangle, Send, TrendingUp, Trophy, LineChart } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { getSession } from "@/lib/session";
import { getDataScope } from "@/lib/scope";
import { Card, CardContent } from "@/components/ui/card";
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

function Kpi({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-4 sm:p-5">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Icon className="h-4 w-4" />
          <span className="text-xs uppercase tracking-wide">{label}</span>
        </div>
        <div className="mt-2 break-words text-xl font-semibold tabular-nums sm:text-2xl">{value}</div>
      </CardContent>
    </Card>
  );
}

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
        title="Admin · company overview"
        description="Everything across the team — totals, per-employee performance, the company funnel, and the forecast. (Admin-only.)"
      />

      <div className="space-y-6 p-4 sm:p-8">
        {/* Company totals */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
          <Kpi icon={Users} label="Customers" value={String(totals.customers)} />
          <Kpi icon={IndianRupee} label="Lifetime value" value={inr(totals.totalLtv)} />
          <Kpi icon={IndianRupee} label="Attributed rev." value={inr(totals.attributedRevenue)} />
          <Kpi icon={AlertTriangle} label="At-risk" value={String(totals.atRisk)} />
          <Kpi icon={Send} label="Campaigns" value={String(totals.campaigns)} />
        </div>

        {/* Manager highlights — who's leading, who needs attention, team-attributed revenue. */}
        <div className="grid gap-3 sm:gap-4 lg:grid-cols-3">
          <Card className="border-success/30">
            <CardContent className="flex items-center gap-3 p-4 sm:p-5">
              <div className="rounded-lg bg-success/10 p-2.5 text-success"><Trophy className="h-5 w-5" /></div>
              <div className="min-w-0">
                <div className="text-xs uppercase tracking-wide text-muted-foreground">Top performer</div>
                <div className="truncate font-semibold">{topPerformer ? topPerformer.name : "—"}</div>
                <div className="text-xs text-muted-foreground">
                  {topPerformer ? `${inr(topPerformer.attributedRevenue)} attributed` : "no data yet"}
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="border-destructive/30">
            <CardContent className="flex items-center gap-3 p-4 sm:p-5">
              <div className="rounded-lg bg-destructive/10 p-2.5 text-destructive"><AlertTriangle className="h-5 w-5" /></div>
              <div className="min-w-0">
                <div className="text-xs uppercase tracking-wide text-muted-foreground">Needs attention</div>
                <div className="truncate font-semibold">{needsAttention && needsAttention.atRisk > 0 ? needsAttention.name : "All clear"}</div>
                <div className="text-xs text-muted-foreground">
                  {needsAttention && needsAttention.atRisk > 0 ? `${needsAttention.atRisk} at-risk customers` : "no high-risk concentration"}
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="border-primary/30">
            <CardContent className="flex items-center gap-3 p-4 sm:p-5">
              <div className="rounded-lg bg-primary/10 p-2.5 text-primary"><IndianRupee className="h-5 w-5" /></div>
              <div className="min-w-0">
                <div className="text-xs uppercase tracking-wide text-muted-foreground">Team attributed revenue</div>
                <div className="truncate text-xl font-semibold tabular-nums">{inr(totals.attributedRevenue)}</div>
                <div className="text-xs text-muted-foreground">across {employees.length} employees</div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Admin-only forecast (heuristic) */}
        <Card className="border-primary/20">
          <CardContent className="p-4 sm:p-6">
            <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold">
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
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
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
                          <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                            <div className="h-full rounded-full bg-primary/80" style={{ width: `${(e.attributedRevenue / maxRev) * 100}%` }} />
                          </div>
                          <span className="w-24 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{inr(e.attributedRevenue)}</span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {employees.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                        No employees yet — seed users + apply the ownerId backfill (NEEDS-HARI-V2).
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
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              <TrendingUp className="h-4 w-4 text-primary" /> Company funnel
            </h2>
            <div className="space-y-2.5">
              {FUNNEL_STAGES.map((s) => {
                const n = stageCount(s);
                return (
                  <div key={s} className="flex items-center gap-3">
                    <div className="w-20 shrink-0 text-xs text-muted-foreground">{COMM_STATUS_LABEL[s]}</div>
                    <div className="h-5 min-w-0 flex-1 overflow-hidden rounded-md bg-muted">
                      <div className="flex h-full items-center justify-end rounded-md bg-primary/80 pr-2 text-[11px] font-medium text-primary-foreground" style={{ width: `${(n / maxStage) * 100}%` }}>
                        {n > 0 ? n : ""}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
