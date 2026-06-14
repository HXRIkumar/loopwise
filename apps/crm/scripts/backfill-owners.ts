/**
 * Assign existing customers + campaigns to the seeded EMPLOYEES (Part C) so the demo has data per
 * employee. Deterministic (stable hash of id → employee) and IDEMPOTENT (only fills rows whose
 * ownerId is null, so re-runs and manually-set owners are preserved). Owner runs on hotspot AFTER
 * the migration + seed-users:
 *   cd apps/crm && npx dotenv -e .env -- npx tsx scripts/backfill-owners.ts
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

async function assign(ids: string[], employeeIds: string[], update: (eid: string, batch: string[]) => Promise<unknown>) {
  const groups = new Map<string, string[]>();
  for (const id of ids) {
    const eid = employeeIds[hash(id) % employeeIds.length];
    (groups.get(eid) ?? groups.set(eid, []).get(eid)!).push(id);
  }
  for (const [eid, batch] of groups) await update(eid, batch);
}

async function main() {
  const employees = await prisma.user.findMany({ where: { role: "EMPLOYEE" }, select: { id: true }, orderBy: { email: "asc" } });
  if (employees.length === 0) {
    console.error("[backfill-owners] no EMPLOYEE users — run scripts/seed-users.ts first.");
    process.exit(1);
  }
  const employeeIds = employees.map((e) => e.id);

  const custs = await prisma.customer.findMany({ where: { ownerId: null }, select: { id: true } });
  await assign(custs.map((c) => c.id), employeeIds, (eid, batch) =>
    prisma.customer.updateMany({ where: { id: { in: batch } }, data: { ownerId: eid } })
  );

  const camps = await prisma.campaign.findMany({ where: { ownerId: null }, select: { id: true } });
  await assign(camps.map((c) => c.id), employeeIds, (eid, batch) =>
    prisma.campaign.updateMany({ where: { id: { in: batch } }, data: { ownerId: eid } })
  );

  console.log(
    `[backfill-owners] assigned ${custs.length} customers + ${camps.length} campaigns across ${employees.length} employees (idempotent).`
  );
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error("[backfill-owners] failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
