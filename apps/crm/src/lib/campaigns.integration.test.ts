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
let hangNextDispatch = false; // the process "dies" mid-dispatch: the call never returns, nothing is released
let failOnCall = 0; // fail the Nth /send/batch call (later batches of a big audience)
let calls = 0;
vi.mock("@/lib/channel", () => ({
  wakeChannel: async () => true,
  sendBatchToChannel: async (sends: { communicationId: string }[]) => {
    // yield so concurrent fires genuinely interleave
    await new Promise((r) => setTimeout(r, 20));
    if (hangNextDispatch) {
      hangNextDispatch = false;
      return new Promise<never>(() => {});
    }
    if (failNextDispatch) {
      failNextDispatch = false;
      throw new Error("channel down");
    }
    calls++;
    if (failOnCall && calls === failOnCall) {
      failOnCall = 0;
      throw new Error("channel down mid-campaign");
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
    hangNextDispatch = false;
    failOnCall = 0;
    calls = 0;
  });

  /** Age every claim on the campaign past DISPATCH_CLAIM_TTL_MS, as if that much time had passed. */
  const ageClaims = (campaignId: string) =>
    prisma.$executeRaw`UPDATE "Communication" SET "dispatchedAt" = now() - interval '11 minutes'
      WHERE "campaignId" = ${campaignId} AND "dispatchedAt" IS NOT NULL`;
  const statusOf = async (id: string) => (await prisma.campaign.findUniqueOrThrow({ where: { id } })).status;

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
    // the fire that won dispatched everything; the others either found it mid-dispatch (IN_PROGRESS)
    // or found every row already accepted (ok, fired 0) — none claims a send it didn't make
    for (const r of results) expect(r.ok || r.code === "IN_PROGRESS").toBe(true);
    expect(results.reduce((n, r) => n + (r.ok ? r.fired : 0), 0)).toBe(audience);
    expect(await statusOf(c.id)).toBe("SENDING");
  });

  it("a later batch failing after earlier ones were accepted leaves the campaign SENDING; a re-fire sends only the rest", async () => {
    process.env.CHANNEL_BATCH_MAX = "2";
    try {
      const c = await approvedCampaign();
      failOnCall = 2; // batch 1 accepted, batch 2 fails
      expect(await campaigns.fireCampaign(c.id)).toEqual({ ok: false, code: "DISPATCH_FAILED" });
      expect(sent).toHaveLength(2);
      // messages are already out: not left APPROVED as if nothing had been sent
      expect(await statusOf(c.id)).toBe("SENDING");

      const comms = await prisma.communication.count({ where: { campaignId: c.id } });
      expect(await campaigns.unsentCount(c.id)).toBe(comms - 2); // what "Resume sending" offers
      expect(await campaigns.fireCampaign(c.id)).toEqual({ ok: true, fired: comms - 2 });
      expect(await campaigns.unsentCount(c.id)).toBe(0);
      expect(sent).toHaveLength(comms);
      expect(new Set(sent).size).toBe(comms); // nobody twice
    } finally {
      delete process.env.CHANNEL_BATCH_MAX;
    }
  });

  it("(a) a re-fire after the claim TTL does NOT resend rows the channel service already accepted", async () => {
    const c = await approvedCampaign();
    const first = await campaigns.fireCampaign(c.id);
    expect(first.ok).toBe(true);
    const comms = await prisma.communication.count({ where: { campaignId: c.id } });
    expect(sent).toHaveLength(comms);
    expect(await prisma.communication.count({ where: { campaignId: c.id, acceptedAt: null } })).toBe(0);

    // 10+ minutes later, no receipt has arrived yet (rows still QUEUED) and someone fires again
    await ageClaims(c.id);
    expect(await campaigns.fireCampaign(c.id)).toEqual({ ok: true, fired: 0 });
    expect(sent).toHaveLength(comms); // nothing went out twice
    expect(await statusOf(c.id)).toBe("SENDING");
  });

  it("(b) a fire DURING a live claim returns IN_PROGRESS without touching the status; after the TTL a later fire sends the killed fire's rows once", async () => {
    const c = await approvedCampaign();
    hangNextDispatch = true;
    void campaigns.fireCampaign(c.id); // claims every row, then "dies" inside the channel call
    await vi.waitFor(async () => {
      expect(await prisma.communication.count({ where: { campaignId: c.id, acceptedAt: null, NOT: { dispatchedAt: null } } })).toBeGreaterThan(0);
    });
    const comms = await prisma.communication.count({ where: { campaignId: c.id } });

    // while that claim is live: no false success, no status flip (the UI keeps showing Fire)
    expect(await campaigns.fireCampaign(c.id)).toEqual({ ok: false, code: "IN_PROGRESS" });
    expect(await statusOf(c.id)).toBe("APPROVED");
    expect(sent).toHaveLength(0);

    // the claim was never accepted, so once it expires a later fire picks the rows up — exactly once
    await ageClaims(c.id);
    expect(await campaigns.fireCampaign(c.id)).toEqual({ ok: true, fired: comms });
    expect(sent).toHaveLength(comms);
    expect(new Set(sent).size).toBe(comms);
    expect(await statusOf(c.id)).toBe("SENDING");
    expect(await campaigns.fireCampaign(c.id)).toEqual({ ok: true, fired: 0 });
    expect(sent).toHaveLength(comms);
  });

  it("(b') a SENDING campaign holding stale, never-accepted claims is resumed by a fire", async () => {
    const c = await approvedCampaign();
    expect((await campaigns.fireCampaign(c.id)).ok).toBe(true);
    const comms = await prisma.communication.findMany({ where: { campaignId: c.id }, select: { id: true } });
    // a resume fire died mid-dispatch on part of the audience: those rows are claimed but not accepted
    const orphaned = comms.slice(0, 2).map((r) => r.id);
    await prisma.$executeRaw`UPDATE "Communication" SET "acceptedAt" = NULL, "dispatchedAt" = now() - interval '11 minutes'
      WHERE id = ANY(${orphaned})`;
    sent.length = 0;

    expect(await campaigns.fireCampaign(c.id)).toEqual({ ok: true, fired: 2 });
    expect(sent.sort()).toEqual([...orphaned].sort());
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
