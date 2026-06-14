import { PrismaClient } from "@prisma/client";

// Singleton so Next.js dev hot-reload doesn't open a new pool on every change.
// At runtime DATABASE_URL is the POOLED (pgbouncer) url; migrations use DIRECT_URL.
//
// Globally omit Customer.tags so default reads never SELECT it until the additive migration is
// applied (the column may not exist yet). Code that needs persisted tags opts in explicitly with a
// guarded `select: { tags: true }`. Derived tags are computed in-memory (lib/tags/pipeline.ts).
function createPrismaClient() {
  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    omit: { customer: { tags: true } },
  });
}

const globalForPrisma = globalThis as unknown as { prisma?: ReturnType<typeof createPrismaClient> };

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
