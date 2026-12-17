/**
 * propose_campaign is idempotent per agent run, on a real database. A tool timeout doesn't cancel the
 * work, so a timed-out propose can still commit; the model then retries it. That retry — or a
 * concurrent duplicate — must get the first campaign back, not a PROPOSED twin.
 * Skipped unless TEST_DATABASE_URL points at a disposable, migrated + seeded database.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { randomUUID } from "node:crypto";

const TEST_DB = process.env.TEST_DATABASE_URL;

type Prisma = (typeof import("@/lib/prisma"))["prisma"];

describe.skipIf(!TEST_DB)("propose_campaign: one campaign per (caller, run, name)", () => {
  let prisma: Prisma;
  let TOOLS: typeof import("./tools")["TOOLS"];
  let executeTool: typeof import("./execute-tool")["executeTool"];
  let approveCampaign: typeof import("@/lib/campaigns")["approveCampaign"];
  const tag = `propose-idem-${randomUUID().slice(0, 8)}`;

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    ({ prisma } = await import("@/lib/prisma"));
    const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`;
    if (!/test/.test(current_database)) throw new Error(`refusing to run against "${current_database}"`);
    ({ TOOLS } = await import("./tools"));
    ({ executeTool } = await import("./execute-tool"));
    ({ approveCampaign } = await import("@/lib/campaigns"));
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.campaign.deleteMany({ where: { name: { startsWith: tag } } });
    await prisma.$disconnect();
  });

  const args = (name: string) => ({
    name,
    goal: "win back",
    channel: "SMS",
    messageTemplate: "Hi {name}",
    segmentFilters: { personas: ["NEW"] },
    reasoning: { summary: "test" },
  });
  const propose = (name: string, requestId: string, timeoutMs?: number) =>
    executeTool(TOOLS, "propose_campaign", args(name), { userId: null, requestId }, { timeoutMs });
  const idOf = (r: { result: unknown }) => (r.result as { campaignId: string }).campaignId;
  const countNamed = (name: string) => prisma.campaign.count({ where: { name } });

  it("a propose that timed out but still committed, retried in the same run, returns that campaign", async () => {
    const name = `${tag}-timeout`;
    const run = randomUUID();
    const timedOut = await propose(name, run, 1);
    expect(timedOut).toMatchObject({ ok: false, errorKind: "timeout" });
    await vi.waitFor(async () => expect(await countNamed(name)).toBe(1)); // the work carried on and committed

    const retry = await propose(name, run);
    expect(retry.ok).toBe(true);
    expect(await countNamed(name)).toBe(1);
    const stored = await prisma.campaign.findFirstOrThrow({ where: { name } });
    expect(idOf(retry)).toBe(stored.id);
    // the tool's output shape is unchanged
    expect(Object.keys(retry.result as object).sort()).toEqual(
      ["audienceSize", "campaignId", "channel", "expectedImpact", "messageTemplate", "name", "reasoning", "segmentDescription", "status"].sort()
    );
  });

  it("concurrent duplicates in one run create exactly one campaign", async () => {
    const name = `${tag}-concurrent`;
    const run = randomUUID();
    const results = await Promise.all([propose(name, run), propose(name, run), propose(name, run)]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(new Set(results.map(idOf)).size).toBe(1);
    expect(await countNamed(name)).toBe(1);
  });

  it("a different run, a different name, or an already-approved proposal gets a new campaign", async () => {
    const name = `${tag}-distinct`;
    const run = randomUUID();
    const first = await propose(name, run);
    expect(idOf(await propose(name, randomUUID()))).not.toBe(idOf(first)); // another run
    expect(idOf(await propose(`${name}-2`, run))).not.toBe(idOf(first)); // another proposal in the run

    expect(await approveCampaign(idOf(first))).toBe(true); // acted on: its key no longer absorbs retries
    const after = await propose(name, run);
    expect(idOf(after)).not.toBe(idOf(first));
    expect((after.result as { status: string }).status).toBe("PROPOSED");
  });
});
