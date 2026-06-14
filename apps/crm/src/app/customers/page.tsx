import { Prisma, type Persona } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/page-header";
import { PageHint } from "@/components/page-hint";
import { CustomersFilter } from "@/components/customers-filter";
import { CustomersTable } from "@/components/customers-table";
import { deriveTags } from "@/lib/tags/pipeline";
import { PERSONAS } from "@/lib/display";

export const dynamic = "force-dynamic";

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; persona?: string }>;
}) {
  const { q, persona } = await searchParams;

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

  return (
    <div>
      <PageHeader
        title="Customers"
        description={`${customers.length} StyleArc customers${
          persona || q ? " matching your filters" : ""
        }, sorted by lifetime value.`}
      >
        <CustomersFilter />
      </PageHeader>

      <div className="p-4 sm:p-8">
        <div className="mb-4">
          <PageHint pageKey="customers">
            Tip: filter to a segment, then head to <strong>Loop</strong> or <strong>New campaign</strong> to act on it.
          </PageHint>
        </div>
        <CustomersTable
          key={`${q ?? ""}|${persona ?? ""}`}
          customers={customers.map((c) => ({
            id: c.id,
            name: c.name,
            email: c.email,
            persona: c.persona,
            ltv: c.ltv,
            totalOrders: c.totalOrders,
            lastOrderDate: c.lastOrderDate ? c.lastOrderDate.toISOString() : null,
            preferredChannel: c.preferredChannel,
            tags: deriveTags(c), // derived in-memory — no DB column needed
          }))}
        />
      </div>
    </div>
  );
}
