/**
 * Scoped customer loader (Part 3) — the one place reads pick up the branch column. Resilient: if the
 * branch column isn't migrated yet (P2022) it retries without it, so the row's effective branch then
 * derives in-memory (lib/branch.ts). Callers apply the session Scope to filter. Keeps marketer/admin
 * scoping working against the real data before any backfill.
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
};

function missingColumn(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2022";
}

/** Load customers (with branch when available) for in-memory scoping. */
export async function loadCustomers(
  where: Prisma.CustomerWhereInput = {},
  take?: number
): Promise<LoadedCustomer[]> {
  try {
    return await prisma.customer.findMany({
      where,
      orderBy: { ltv: "desc" },
      take,
      select: { ...FIELDS, branch: true },
    });
  } catch (e) {
    if (!missingColumn(e)) throw e;
    const rows = await prisma.customer.findMany({ where, orderBy: { ltv: "desc" }, take, select: FIELDS });
    return rows.map((r) => ({ ...r, branch: null }));
  }
}
