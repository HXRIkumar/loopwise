/**
 * Backfill a stable branch into Customer.branch where it's null. IDEMPOTENT (re-running = 0 changes).
 * Needs the DB + the applied Customer.branch migration — the OWNER runs it with the hotspot:
 *   cd apps/crm && npx dotenv -e .env -- npx tsx scripts/backfill-branch.ts
 * Uses its own PrismaClient (no global omit) so it can read/write the branch column. Existing rows
 * get their derived branch (branchOf); rows that already have a branch (e.g. new customers) are left.
 */
import { PrismaClient } from "@prisma/client";
import { branchOf } from "../src/lib/branch";

const prisma = new PrismaClient();

async function main() {
  const customers = await prisma.customer.findMany({ select: { id: true, branch: true } });
  let updated = 0;
  for (const c of customers) {
    if (c.branch) continue; // keep explicitly-set branches
    await prisma.customer.update({ where: { id: c.id }, data: { branch: branchOf(c.id) } });
    updated++;
  }
  console.log(`[backfill-branch] ${updated}/${customers.length} customers set (idempotent re-run = 0).`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error("[backfill-branch] failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
