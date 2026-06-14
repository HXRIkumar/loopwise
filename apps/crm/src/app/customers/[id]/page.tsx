import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/page-header";
import { PersonaBadge, ChannelBadge } from "@/components/badges";
import { CustomerTagsEditor } from "@/components/customer-tags-editor";
import { deriveTags, mergeTags } from "@/lib/tags/pipeline";
import { scoreCustomer } from "@/lib/predict/score";
import { ChurnBadge, LikelihoodMeter } from "@/components/risk-badges";
import { RiskRationale } from "@/components/risk-rationale";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { inr, relativeDays } from "@/lib/utils";

export const dynamic = "force-dynamic";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Card>
      <CardContent className="p-5">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      </CardContent>
    </Card>
  );
}

export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: { orders: { orderBy: { createdAt: "desc" } } },
  });

  if (!customer) notFound();

  // Predictive score (Item 5) — heuristic RFM over this customer's real fields, vs the cohort avg LTV.
  // Real order timestamps enable the trend ("buying less often lately") signal here.
  const avgAgg = await prisma.customer.aggregate({ _avg: { ltv: true } });
  const score = scoreCustomer(
    { ...customer, orderDates: customer.orders.map((o) => o.createdAt) },
    { cohortAvgLtv: Math.round(avgAgg._avg.ltv ?? 0) }
  );

  // Manual tags live in Customer.tags (additive migration). Read them guarded — if the column isn't
  // applied yet, fall back to none. Derived tags always compute in-memory.
  let persistedTags: string[] = [];
  try {
    const row = await prisma.customer.findUnique({ where: { id }, select: { tags: true } });
    persistedTags = row?.tags ?? [];
  } catch {
    persistedTags = [];
  }
  const allTags = mergeTags(deriveTags(customer), persistedTags);

  return (
    <div>
      <PageHeader title={customer.name} description={customer.email}>
        <Link
          href="/customers"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> All customers
        </Link>
      </PageHeader>

      <div className="space-y-6 p-8">
        <div className="flex flex-wrap items-center gap-2">
          <PersonaBadge persona={customer.persona} />
          <span className="text-sm text-muted-foreground">prefers</span>
          <ChannelBadge channel={customer.preferredChannel} />
          <span className="text-sm text-muted-foreground">· {customer.phone}</span>
        </div>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Stat label="Lifetime value" value={inr(customer.ltv)} />
          <Stat label="Total orders" value={String(customer.totalOrders)} />
          <Stat label="Last order" value={relativeDays(customer.lastOrderDate)} />
          <Stat
            label="Avg order value"
            value={inr(customer.totalOrders ? customer.ltv / customer.totalOrders : 0)}
          />
        </div>

        <Card>
          <CardContent className="space-y-3 p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">
                Predicted · heuristic estimate
              </div>
              <ChurnBadge band={score.churnBand} score={score.churnRisk} />
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
              <div>
                <span className="text-muted-foreground">Churn risk </span>
                <span className="font-medium tabular-nums">{Math.round(score.churnRisk * 100)}%</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground">Likely to buy</span>
                <LikelihoodMeter value={score.purchaseLikelihood} />
              </div>
            </div>
            <ul className="space-y-1 text-sm text-muted-foreground">
              {score.reasons.map((r, i) => (
                <li key={i} className="flex gap-2">
                  <span className="text-primary">•</span>
                  <span>{r}</span>
                </li>
              ))}
            </ul>
            <RiskRationale
              name={customer.name}
              churnBand={score.churnBand}
              purchaseLikelihood={score.purchaseLikelihood}
              reasons={score.reasons}
            />
            <p className="text-[11px] text-muted-foreground">
              RFM heuristic from this customer&apos;s real orders &amp; value — a transparent estimate, not a
              trained model.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-3 p-5">
            <div className="text-xs uppercase tracking-wide text-muted-foreground">Tags</div>
            <CustomerTagsEditor customerId={customer.id} initialTags={allTags} />
            <p className="text-[11px] text-muted-foreground">
              Violet = auto-derived from this customer&apos;s data; others are manual.
            </p>
          </CardContent>
        </Card>

        <div>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Order history
          </h2>
          <div className="rounded-xl border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Channel</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Attribution</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {customer.orders.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell className="text-muted-foreground">
                      {o.createdAt.toLocaleDateString("en-IN", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </TableCell>
                    <TableCell>{o.category}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {o.channel === "ONLINE" ? "Online" : "Offline"}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {inr(o.amount)}
                    </TableCell>
                    <TableCell>
                      {o.attributedCommunicationId ? (
                        <span className="text-xs font-medium text-primary">
                          Campaign-attributed
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Organic</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {customer.orders.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="py-12 text-center text-muted-foreground">
                      No orders yet.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      </div>
    </div>
  );
}
