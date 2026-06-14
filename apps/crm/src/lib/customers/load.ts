/**
 * Scoped customer loader (Part 3/C) — the one place reads pick up the additive owner/branch columns.
 * Resilient: if a column isn't migrated yet (P2022) it retries without it (branch/ownerId → null), so
 * the app never crashes pre-migration. Callers apply the session DataScope (ownerId) to filter.
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const FIELDS = {
  id: true,
  name: true,
  email: true,
  phone: true,
  persona: true,
  ltv: true,
  totalOrders: true,
  lastOrderDate: true,
  preferredChannel: true,
  createdAt: true,
} as const;

export type LoadedCustomer = Prisma.CustomerGetPayload<{ select: typeof FIELDS }> & {
  branch: string | null;
  ownerId: string | null;
};

function missingColumn(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2022";
}

/** Load customers (with branch + ownerId when migrated) for in-memory scoping. */
export async function loadCustomers(
  where: Prisma.CustomerWhereInput = {},
  take?: number
): Promise<LoadedCustomer[]> {
  try {
    return await prisma.customer.findMany({
      where,
      orderBy: { ltv: "desc" },
      take,
      select: { ...FIELDS, branch: true, ownerId: true },
    });
  } catch (e) {
    if (!missingColumn(e)) throw e;
    const rows = await prisma.customer.findMany({ where, orderBy: { ltv: "desc" }, take, select: FIELDS });
    return rows.map((r) => ({ ...r, branch: null, ownerId: null }));
  }
}
