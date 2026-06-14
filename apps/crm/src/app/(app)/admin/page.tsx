import { redirect } from "next/navigation";
import { Building2, Users, IndianRupee, AlertTriangle, Send } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { getSession } from "@/lib/session";
import { getScope } from "@/lib/scope";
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

export const dynamic = "force-dynamic";

function Kpi({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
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
  // Admin is the only role that sees cross-branch totals; marketers are sent back to their scope.
  if (getScope(await getSession()).role !== "admin") redirect("/");

  const { branches, totals, campaignCount } = await getAdminRollup();
  const maxLtv = Math.max(1, ...branches.map((b) => b.totalLtv));

  return (
    <div>
      <PageHeader
        title="Admin · all branches"
        description="Centralized rollup across StyleArc branches — customers, value, attributed revenue and churn risk per branch."
      />

      <div className="space-y-6 p-4 sm:p-8">
        <div className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/[0.04] px-3 py-2 text-xs text-muted-foreground">
          <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
          <span>
            A multi-branch view over StyleArc&apos;s real customer base — customers are partitioned into
            branches by a stable rule so a regional manager can compare performance. The numbers are
            real; the branch split is a derived view (one dataset, not separate tenants).
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
          <Kpi icon={Users} label="Customers" value={String(totals.customers)} />
          <Kpi icon={IndianRupee} label="Lifetime value" value={inr(totals.totalLtv)} />
          <Kpi icon={IndianRupee} label="Attributed rev." value={inr(totals.attributedRevenue)} />
          <Kpi icon={AlertTriangle} label="At-risk" value={String(totals.atRisk)} />
          <Kpi icon={Send} label="Campaigns" value={String(campaignCount)} />
        </div>

        <Card>
          <CardContent className="p-4 sm:p-6">
            <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              <Building2 className="h-4 w-4 text-primary" /> By branch
            </h2>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Branch</TableHead>
                    <TableHead className="text-right">Customers</TableHead>
                    <TableHead>Lifetime value</TableHead>
                    <TableHead className="text-right">At-risk</TableHead>
                    <TableHead className="text-right">Attributed rev.</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {branches.map((b) => (
                    <TableRow key={b.branch}>
                      <TableCell className="font-medium">{b.branch}</TableCell>
                      <TableCell className="text-right tabular-nums">{b.customers}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-primary/80"
                              style={{ width: `${(b.totalLtv / maxLtv) * 100}%` }}
                            />
                          </div>
                          <span className="w-24 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                            {inr(b.totalLtv)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {b.atRisk > 0 ? (
                          <span className="font-medium text-destructive">{b.atRisk}</span>
                        ) : (
                          b.atRisk
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{inr(b.attributedRevenue)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
