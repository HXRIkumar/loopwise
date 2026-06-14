import { Prisma, type Persona } from "@prisma/client";
import { PageHeader } from "@/components/page-header";
import { CustomersFilter } from "@/components/customers-filter";
import { CustomersActions } from "@/components/customers-actions";
import { CustomersTable } from "@/components/customers-table";
import { SmartSearch } from "@/components/smart-search";
import { deriveTags } from "@/lib/tags/pipeline";
import { loadCustomers } from "@/lib/customers/load";
import { getSession } from "@/lib/session";
import { getScope, scopeFilter } from "@/lib/scope";
import { PERSONAS } from "@/lib/display";

export const dynamic = "force-dynamic";

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; persona?: string; add?: string; search?: string }>;
}) {
  const { q, persona, add, search } = await searchParams;
  const scope = getScope(await getSession());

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

  // Load (with branch when migrated) then apply the session scope — marketer sees only their branch.
  const loaded = await loadCustomers(where, 500);
  const customers = scopeFilter(scope, loaded);

  return (
    <div>
      <PageHeader
        title="Customers"
        description={`${customers.length} ${scope.role === "marketer" ? scope.label + " " : ""}customers${
          persona || q ? " matching your filters" : ""
        }, sorted by lifetime value.`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <CustomersFilter />
          <CustomersActions defaultBranch={scope.branch ?? undefined} autoOpenAdd={add === "1"} />
        </div>
      </PageHeader>

      <div className="space-y-4 p-4 sm:p-8">
        <SmartSearch initialQuery={search}>
          <CustomersTable
            key={`${q ?? ""}|${persona ?? ""}|${scope.branch ?? "all"}`}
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
