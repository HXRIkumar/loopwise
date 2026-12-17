/**
 * Per-user agent limits against the real AgentRun ledger. Skipped unless TEST_DATABASE_URL is set.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";

const TEST_DB = process.env.TEST_DATABASE_URL;
type Prisma = (typeof import("@/lib/prisma"))["prisma"];

describe.skipIf(!TEST_DB)("agent limits", () => {
  let prisma: Prisma;
  let checkAgentLimits: typeof import("./limits")["checkAgentLimits"];
  const userId = `limits-test-${randomUUID()}`;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    ({ prisma } = await import("@/lib/prisma"));
    const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`;
    if (!/test/.test(current_database)) throw new Error(`refusing to run against "${current_database}"`);
    ({ checkAgentLimits } = await import("./limits"));
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.agentRun.deleteMany({ where: { userId } });
    await prisma.$disconnect();
  });

  const run = (createdAt: Date, costUsd: number) =>
    prisma.agentRun.create({
      data: { userId, prompt: "x", provider: "mock", decisionJson: {}, reasoningJson: {}, costUsd, latencyMs: 1, createdAt },
    });

  it("allows a user under both limits, and anonymous callers", async () => {
    expect(await checkAgentLimits(userId)).toEqual({ ok: true });
    expect(await checkAgentLimits(null)).toEqual({ ok: true });
  });

  it("rate-limits a burst within one minute", async () => {
    const now = new Date();
    for (let i = 0; i < 3; i++) await run(new Date(now.getTime() - 5_000), 0.001);
    const d = await checkAgentLimits(userId, now, { perMinute: 3, dailyBudgetUsd: 100 });
    expect(d).toMatchObject({ ok: false, code: "agent_rate_limited", retryAfterSeconds: 60 });
    // a minute later the burst no longer counts
    expect(await checkAgentLimits(userId, new Date(now.getTime() + 61_000), { perMinute: 3, dailyBudgetUsd: 100 })).toEqual({ ok: true });
  });

  it("stops a user who has spent today's budget, and tells them when it resets", async () => {
    const now = new Date();
    await run(now, 0.6); // spent today (UTC)
    const d = await checkAgentLimits(userId, now, { perMinute: 100, dailyBudgetUsd: 0.5 });
    expect(d).toMatchObject({ ok: false, code: "agent_daily_budget_exceeded" });
    if (!d.ok) expect(d.retryAfterSeconds).toBeGreaterThan(0);
  });
});
