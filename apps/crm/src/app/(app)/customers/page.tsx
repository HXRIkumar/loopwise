import { Prisma, type Persona } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/page-header";
import { CustomersFilter } from "@/components/customers-filter";
import { CustomersActions } from "@/components/customers-actions";
import { CustomersTable } from "@/components/customers-table";
import { SmartSearch } from "@/components/smart-search";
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
        description={`${customers.length} StyleArc customers${persona || q ? " matching your filters" : ""}, sorted by lifetime value.`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <CustomersFilter />
          <CustomersActions />
        </div>
      </PageHeader>

      <div className="space-y-4 p-4 sm:p-8">
        <SmartSearch>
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
        </SmartSearch>
      </div>
    </div>
  );
}
