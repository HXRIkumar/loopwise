/**
 * Fire + idempotency against a real Postgres (row locks and atomic claims can't be faked in memory).
 * Skipped unless TEST_DATABASE_URL points at a disposable, migrated + seeded database:
 *
 *   TEST_DATABASE_URL=postgresql://…/loopwise_test npx vitest run src/lib/campaigns.integration.test.ts
 *
 * The channel service is replaced by a recorder, so "sent" means "handed to the channel service".
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { randomUUID } from "node:crypto";

const TEST_DB = process.env.TEST_DATABASE_URL;

const sent: string[] = [];
let failNextDispatch = false;
vi.mock("@/lib/channel", () => ({
  wakeChannel: async () => true,
  sendBatchToChannel: async (sends: { communicationId: string }[]) => {
    // yield so concurrent fires genuinely interleave
    await new Promise((r) => setTimeout(r, 20));
    if (failNextDispatch) {
      failNextDispatch = false;
      throw new Error("channel down");
    }
    sent.push(...sends.map((s) => s.communicationId));
    return { accepted: sends.length, queued: 0 };
  },
}));

type Prisma = (typeof import("@/lib/prisma"))["prisma"];

describe.skipIf(!TEST_DB)("fireCampaign + idempotency on a real database", () => {
  let prisma: Prisma;
  let campaigns: typeof import("@/lib/campaigns");
  let idem: typeof import("@/lib/http/idempotency");
  const created: string[] = [];

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    ({ prisma } = await import("@/lib/prisma"));
    const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`;
    if (!/test/.test(current_database)) throw new Error(`refusing to run against "${current_database}"`);
    campaigns = await import("@/lib/campaigns");
    idem = await import("@/lib/http/idempotency");
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.campaign.deleteMany({ where: { id: { in: created } } }); // cascades communications
    await prisma.idempotencyKey.deleteMany({ where: { scope: { contains: " test POST " } } });
    await prisma.$disconnect();
  });

  beforeEach(() => {
    sent.length = 0;
    failNextDispatch = false;
  });

  async function approvedCampaign() {
    const c = await campaigns.createCampaign({
      name: `fire-test-${randomUUID()}`,
      goal: "test",
      filter: { personas: ["DORMANT"] },
      messageTemplate: "Hi {name}, {offer}",
      offer: "10% off",
      channel: "WHATSAPP",
    });
    created.push(c.id);
    expect(await campaigns.approveCampaign(c.id)).toBe(true);
    return c;
  }

  it("five concurrent fires dispatch every customer exactly once", async () => {
    const c = await approvedCampaign();
    const results = await Promise.all(Array.from({ length: 5 }, () => campaigns.fireCampaign(c.id)));

    const audience = await prisma.customer.count({ where: { persona: "DORMANT" } });
    const comms = await prisma.communication.count({ where: { campaignId: c.id } });
    expect(comms).toBe(audience); // rows created once, not 5×
    expect(sent).toHaveLength(audience); // each handed to the channel once
    expect(new Set(sent).size).toBe(audience);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(results.reduce((n, r) => n + (r.ok ? r.fired : 0), 0)).toBe(audience);
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("SENDING");
  });

  it("a failed dispatch releases its claim, stays re-fireable, and the retry sends the same rows once", async () => {
    const c = await approvedCampaign();
    failNextDispatch = true;
    expect(await campaigns.fireCampaign(c.id)).toEqual({ ok: false, code: "DISPATCH_FAILED" });
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("APPROVED");
    expect(sent).toHaveLength(0);

    const retry = await campaigns.fireCampaign(c.id);
    expect(retry.ok).toBe(true);
    const comms = await prisma.communication.count({ where: { campaignId: c.id } });
    expect(sent).toHaveLength(comms);
    // nothing left to claim: a third fire sends nothing new
    expect(await campaigns.fireCampaign(c.id)).toEqual({ ok: true, fired: 0 });
    expect(sent).toHaveLength(comms);
  });

  it("refuses to fire a campaign that hasn't been approved", async () => {
    const c = await campaigns.createCampaign({
      name: `fire-test-${randomUUID()}`,
      goal: "test",
      filter: { personas: ["NEW"] },
      messageTemplate: "Hi {name}",
      channel: "SMS",
    });
    created.push(c.id);
    expect(await campaigns.fireCampaign(c.id)).toEqual({ ok: false, code: "NOT_FIREABLE" });
  });

  it("Idempotency-Key: concurrent duplicates run the handler once; retries replay; a reused key with a new body is rejected", async () => {
    let runs = 0;
    const handler = async (req: Request) => {
      runs++;
      await new Promise((r) => setTimeout(r, 30));
      return Response.json({ echoed: await req.text(), run: runs }, { status: 201 });
    };
    const key = randomUUID();
    const make = (body: string) =>
      new Request("http://crm/api/x", { method: "POST", body, headers: { "idempotency-key": key } });

    const [a, b] = await Promise.all([
      idem.withIdempotency(make('{"n":1}'), "test POST /api/x", handler),
      idem.withIdempotency(make('{"n":1}'), "test POST /api/x", handler),
    ]);
    expect(runs).toBe(1);
    expect([a.status, b.status].sort()).toEqual([201, 409]); // the loser is told to retry

    const replay = await idem.withIdempotency(make('{"n":1}'), "test POST /api/x", handler);
    expect(runs).toBe(1);
    expect(replay.status).toBe(201);
    expect(replay.headers.get("idempotent-replayed")).toBe("true");
    expect(await replay.json()).toEqual({ echoed: '{"n":1}', run: 1 });

    const reused = await idem.withIdempotency(make('{"n":2}'), "test POST /api/x", handler);
    expect(reused.status).toBe(422);
    expect(runs).toBe(1);
  });

  it("without the header, requests are not deduplicated (opt-in)", async () => {
    let runs = 0;
    const handler = async () => {
      runs++;
      return Response.json({ ok: true });
    };
    const req = () => new Request("http://crm/api/x", { method: "POST", body: "{}" });
    await idem.withIdempotency(req(), "test POST /api/y", handler);
    await idem.withIdempotency(req(), "test POST /api/y", handler);
    expect(runs).toBe(2);
  });
});
