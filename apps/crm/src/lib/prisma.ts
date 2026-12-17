import { PrismaClient } from "@prisma/client";

// Singleton so Next.js dev hot-reload doesn't open a new pool on every change.
// At runtime DATABASE_URL is the POOLED (pgbouncer) url; migrations use DIRECT_URL.
//
// Globally omit Customer.tags AND Customer.branch so default reads never SELECT them until their
// additive migrations are applied (the columns may not exist yet). Code that needs them opts in with
// a guarded `select`. Derived tags compute in-memory (lib/tags/pipeline.ts); a customer's effective
// branch falls back to a stable derivation when the column is absent (lib/branch.ts).
function createPrismaClient() {
  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    // Additive columns are omitted from default reads so the app is safe before each migration is
    // applied; code that needs them opts in with a guarded `select`.
    omit: {
      customer: { tags: true, branch: true, ownerId: true },
      campaign: { ownerId: true, proposalKey: true },
      communication: { dispatchedAt: true, acceptedAt: true },
      agentRun: {
        userId: true,
        status: true,
        model: true,
        latencyMs: true,
        llmLatencyMs: true,
        toolCalls: true,
        toolErrors: true,
        inputTokens: true,
        outputTokens: true,
        costUsd: true,
        traceId: true,
      },
    },
  });
}

const globalForPrisma = globalThis as unknown as { prisma?: ReturnType<typeof createPrismaClient> };

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
