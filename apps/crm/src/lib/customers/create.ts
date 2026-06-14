/**
 * Server-side customer create helpers (single + bulk). Resilient to the additive `branch` column not
 * being migrated yet: if a write hits Prisma P2022 (column missing) it retries WITHOUT branch, so
 * add-customer/import keep working pre-migration (branch then derives in-memory, lib/branch.ts) and
 * persist the chosen branch once the migration is applied. Dedupe on the unique email.
 */
import { Prisma, type Persona } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { NewCustomerInput } from "./import";

function isMissingBranch(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2022";
}
export function isDuplicateEmail(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

function baseData(input: NewCustomerInput) {
  return {
    name: input.name,
    email: input.email,
    phone: input.phone,
    persona: input.persona as Persona,
    preferredChannel: "WHATSAPP" as const, // sensible default; not asked for on the form
    ltv: input.ltv ?? 0,
    totalOrders: input.totalOrders ?? 0,
  };
}

/** Create one customer, owned by the creating user (Part C). Throws P2002 → caller maps to "email exists". */
export async function createCustomer(
  input: NewCustomerInput,
  ownerId?: string | null
): Promise<{ id: string; branchPersisted: boolean }> {
  const base = baseData(input);
  try {
    const c = await prisma.customer.create({ data: { ...base, branch: input.branch ?? null, ownerId: ownerId ?? null } });
    return { id: c.id, branchPersisted: true };
  } catch (e) {
    // Pre-migration fallback (branch/ownerId column missing): create the base row so add-customer
    // still works; ownership/branch get set once the migration lands.
    if (isMissingBranch(e)) {
      const c = await prisma.customer.create({ data: base });
      return { id: c.id, branchPersisted: false };
    }
    throw e;
  }
}

/** Bulk create in bounded batches owned by the importer; skips existing emails — never throws on dupes. */
export async function createCustomersBulk(
  rows: NewCustomerInput[],
  ownerId?: string | null
): Promise<{ created: number; skippedExisting: number; branchPersisted: boolean }> {
  if (rows.length === 0) return { created: 0, skippedExisting: 0, branchPersisted: true };

  const existing = await prisma.customer.findMany({
    where: { email: { in: rows.map((r) => r.email) } },
    select: { email: true },
  });
  const existingSet = new Set(existing.map((e) => e.email));
  const fresh = rows.filter((r) => !existingSet.has(r.email));
  const skippedExisting = rows.length - fresh.length;

  let created = 0;
  let branchPersisted = true;
  const BATCH = 100;
  for (let i = 0; i < fresh.length; i += BATCH) {
    const chunk = fresh.slice(i, i + BATCH);
    const withExtras = chunk.map((r) => ({ ...baseData(r), branch: r.branch ?? null, ownerId: ownerId ?? null }));
    try {
      const res = await prisma.customer.createMany({ data: withExtras, skipDuplicates: true });
      created += res.count;
    } catch (e) {
      if (!isMissingBranch(e)) throw e;
      branchPersisted = false;
      const res = await prisma.customer.createMany({ data: chunk.map(baseData), skipDuplicates: true });
      created += res.count;
    }
  }
  return { created, skippedExisting, branchPersisted };
}
