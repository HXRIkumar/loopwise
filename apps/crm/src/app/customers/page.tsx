import { Prisma, type Persona } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/page-header";
import { PageHint } from "@/components/page-hint";
import { CustomersFilter } from "@/components/customers-filter";
import { CustomersTable } from "@/components/customers-table";
import { SmartSearch } from "@/components/smart-search";
import { deriveTags } from "@/lib/tags/pipeline";
import { scoreCustomer, PURCHASE_HIGH } from "@/lib/predict/score";
import { cohortAvgLtv } from "@/lib/predict/score-data";
import { PERSONAS } from "@/lib/display";

export const dynamic = "force-dynamic";

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; persona?: string; risk?: string; intent?: string }>;
}) {
  const { q, persona, risk, intent } = await searchParams;

  const where: Prisma.CustomerWhereInput = {};
  if (persona && (PERSONAS as string[]).includes(persona)) {
    where.persona = persona as Persona;
  }
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { email: { contains: q, mode: "insensitive" } },
    ];
  }

  const customers = await prisma.customer.findMany({
    where,
    orderBy: { ltv: "desc" },
    take: 500,
  });

  // Predictive scores (Item 5) are derived in-memory from real fields, vs the loaded set's cohort avg.
  const avg = cohortAvgLtv(customers);
  let scored = customers.map((c) => ({ c, s: scoreCustomer(c, { cohortAvgLtv: avg }) }));

  // Predictive filters surfaced from the dashboard widget — applied over the scored set.
  if (risk === "high") scored = scored.filter((x) => x.s.churnBand === "high");
  if (intent === "high") scored = scored.filter((x) => x.s.purchaseLikelihood >= PURCHASE_HIGH);

  const filterNote = [
    risk === "high" ? "at high churn risk" : null,
    intent === "high" ? "high-intent (likely to buy)" : null,
    persona || q ? "matching your filters" : null,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <div>
      <PageHeader
        title="Customers"
        description={`${scored.length} StyleArc customers${filterNote ? ` ${filterNote}` : ""}, sorted by lifetime value.`}
      >
        <CustomersFilter />
      </PageHeader>

      <div className="p-4 sm:p-8">
        <div className="mb-4">
          <PageHint pageKey="customers">
            Tip: filter to a segment, then head to <strong>Loop</strong> or <strong>New campaign</strong> to act on it.
            Churn risk &amp; purchase likelihood are heuristic estimates from each customer&apos;s real RFM signals.
          </PageHint>
        </div>
        <SmartSearch>
          <CustomersTable
            key={`${q ?? ""}|${persona ?? ""}|${risk ?? ""}|${intent ?? ""}`}
            customers={scored.map(({ c, s }) => ({
              id: c.id,
              name: c.name,
              email: c.email,
              persona: c.persona,
              ltv: c.ltv,
              totalOrders: c.totalOrders,
              lastOrderDate: c.lastOrderDate ? c.lastOrderDate.toISOString() : null,
              preferredChannel: c.preferredChannel,
              tags: deriveTags(c), // derived in-memory — no DB column needed
              churnRisk: s.churnRisk,
              churnBand: s.churnBand,
              purchaseLikelihood: s.purchaseLikelihood,
            }))}
          />
        </SmartSearch>
      </div>
    </div>
  );
}
