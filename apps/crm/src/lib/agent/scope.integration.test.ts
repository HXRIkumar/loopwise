/**
 * Data scoping through the agent's tools, on a real database: an EMPLOYEE's agent can only see and
 * target the customers they own, and nothing the model puts in the arguments can widen that.
 * Skipped unless TEST_DATABASE_URL points at a disposable, migrated + seeded database.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";

const TEST_DB = process.env.TEST_DATABASE_URL;

type Prisma = (typeof import("@/lib/prisma"))["prisma"];

describe.skipIf(!TEST_DB)("agent tools respect the caller's data scope", () => {
  let prisma: Prisma;
  let TOOLS: typeof import("./tools")["TOOLS"];
  let executeTool: typeof import("./execute-tool")["executeTool"];
  const owner = `scope-test-${randomUUID()}`;
  let owned: string[] = [];
  const campaigns: string[] = [];

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    ({ prisma } = await import("@/lib/prisma"));
    const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`;
    if (!/test/.test(current_database)) throw new Error(`refusing to run against "${current_database}"`);
    ({ TOOLS } = await import("./tools"));
    ({ executeTool } = await import("./execute-tool"));
    // give this test's employee three dormant customers
    const picks = await prisma.customer.findMany({ where: { persona: "DORMANT", ownerId: null }, take: 3, select: { id: true } });
    owned = picks.map((c) => c.id);
    await prisma.customer.updateMany({ where: { id: { in: owned } }, data: { ownerId: owner } });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.campaign.deleteMany({ where: { id: { in: campaigns } } });
    await prisma.customer.updateMany({ where: { id: { in: owned } }, data: { ownerId: null } });
    await prisma.$disconnect();
  });

  const employee = () => ({ userId: owner, restrictToOwnerId: owner, requestId: "scope-test" });

  it("analyse_audience counts only the employee's own customers", async () => {
    const all = await executeTool(TOOLS, "analyse_audience", { personas: ["DORMANT"] }, { userId: null });
    const mine = await executeTool(TOOLS, "analyse_audience", { personas: ["DORMANT"] }, employee());
    expect((all.result as { count: number }).count).toBeGreaterThan(3);
    expect((mine.result as { count: number }).count).toBe(3);
  });

  it("an ownerId supplied by the model cannot widen or switch the scope", async () => {
    const r = await executeTool(TOOLS, "analyse_audience", { personas: ["DORMANT"], ownerId: "someone-else" }, employee());
    expect((r.result as { count: number }).count).toBe(3);
  });

  it("propose_campaign stores the scope, so firing later can't reach other customers", async () => {
    const r = await executeTool(
      TOOLS,
      "propose_campaign",
      {
        name: "scope test",
        goal: "test",
        channel: "SMS",
        messageTemplate: "Hi {name}",
        segmentFilters: { personas: ["DORMANT"] },
        reasoning: { summary: "test" },
      },
      employee()
    );
    expect(r.ok).toBe(true);
    const { campaignId, audienceSize } = r.result as { campaignId: string; audienceSize: number };
    campaigns.push(campaignId);
    expect(audienceSize).toBe(3);
    const stored = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    expect(stored.segmentSnapshotJson).toMatchObject({ ownerId: owner });
  });
});
