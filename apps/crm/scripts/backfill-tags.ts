/**
 * Backfill derived tags into Customer.tags. IDEMPOTENT: re-running produces no changes (derived tags
 * are recomputed; manual tags preserved). Needs the DB + the applied Customer.tags migration — the
 * OWNER runs it with the hotspot:  cd apps/crm && npx tsx scripts/backfill-tags.ts
 * Uses its own PrismaClient (no global omit) so it can read/write the tags column.
 */
import { PrismaClient } from "@prisma/client";
import { deriveTags, mergeTags } from "../src/lib/tags/pipeline";

const prisma = new PrismaClient();

async function main() {
  const customers = await prisma.customer.findMany({
    select: { id: true, persona: true, ltv: true, totalOrders: true, lastOrderDate: true, tags: true },
  });

  let updated = 0;
  for (const c of customers) {
    const next = mergeTags(deriveTags(c), c.tags);
    const unchanged = next.length === c.tags.length && next.every((t) => c.tags.includes(t));
    if (!unchanged) {
      await prisma.customer.update({ where: { id: c.id }, data: { tags: next } });
      updated++;
    }
  }
  console.log(`[backfill-tags] ${updated}/${customers.length} customers updated (idempotent re-run = 0).`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error("[backfill-tags] failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
