/**
 * Fire → channel → receipts, end to end on a real Postgres, with the REAL lib/channel.ts (wake, signed
 * POST, timeout, retry) talking to a fake channel service over HTTP. Covers the two retry faults:
 *   - the channel answers 503, then 202 on the retry  → every communication is handed over once
 *   - the channel accepts, but its 202 never reaches us (timeout) → we retry and it gets the batch
 *     twice; deterministic providerEventIds make the duplicate lifecycle collapse at UNIQUE
 *     (providerEventId), so each communication still ends with one event per stage
 * The fake channel emits each lifecycle the way the real one does: providerEventId =
 * uuid(sha256("<communicationId>:<stage>")) (channel-service/src/simulator.ts).
 *
 * Skipped unless TEST_DATABASE_URL points at a disposable, migrated + seeded database.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createHash, randomUUID } from "node:crypto";

const TEST_DB = process.env.TEST_DATABASE_URL;
const HMAC_KEY = randomUUID(); // shared by the CRM under test and the fake channel; generated per run

type Send = { communicationId: string; channel: string };
type Prisma = (typeof import("@/lib/prisma"))["prisma"];

const stableUuid = (s: string) => {
  const h = createHash("sha256").update(s).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
};

/** A fake channel service: answers each /send/batch per `plan`, verifying the CRM's signature. */
function startFakeChannel() {
  const state = {
    plan: [] as Array<"503" | "202" | "accept-then-stall">,
    requests: 0,
    badSignatures: 0,
    accepted: [] as Send[][], // one entry per batch the channel took on
  };
  let verify: (header: string | undefined, path: string, body: string) => boolean = () => true;
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const path = new URL(req.url!, "http://channel").pathname;
      if (path === "/health") return void res.writeHead(200).end("{}");
      state.requests++;
      const body = Buffer.concat(chunks).toString();
      if (!verify(req.headers["x-loopwise-signature"] as string | undefined, path, body)) {
        state.badSignatures++;
        return void res.writeHead(401).end("{}");
      }
      const step = state.plan.shift() ?? "202";
      if (step === "503") return void res.writeHead(503).end('{"error":"queue unavailable"}');
      const { sends } = JSON.parse(body) as { sends: Send[] };
      state.accepted.push(sends);
      if (step === "accept-then-stall") return; // durably accepted, but the 202 never arrives
      res.writeHead(202, { "content-type": "application/json" }).end(JSON.stringify({ accepted: sends.length, queued: 0 }));
    });
  });
  return {
    state,
    setVerifier: (fn: typeof verify) => (verify = fn),
    listen: () => new Promise<string>((r) => server.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${(server.address() as AddressInfo).port}`))),
    close: () => {
      server.closeAllConnections();
      return new Promise<void>((r) => server.close(() => r()));
    },
  };
}

describe.skipIf(!TEST_DB)("fire with channel retries, end to end (real channel client, fake channel service)", () => {
  const channel = startFakeChannel();
  let prisma: Prisma;
  let campaigns: typeof import("@/lib/campaigns");
  let ingestReceipt: (typeof import("@/lib/receipts"))["ingestReceipt"];
  const created: string[] = [];

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DB;
    process.env.CHANNEL_SERVICE_URL = await channel.listen();
    process.env.CHANNEL_SEND_TIMEOUT_MS = "500";
    process.env.CHANNEL_SEND_RETRIES = "2";
    process.env.CHANNEL_WAKE_MAX_WAIT_MS = "5000";
    process.env.WEBHOOK_SIGNING_SECRET = HMAC_KEY;
    ({ prisma } = await import("@/lib/prisma"));
    const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`;
    if (!/test/.test(current_database)) throw new Error(`refusing to run against "${current_database}"`);
    campaigns = await import("@/lib/campaigns");
    ({ ingestReceipt } = await import("@/lib/receipts"));
    const { verifySignature } = await import("@/lib/http/signing");
    channel.setVerifier((header, path, body) => verifySignature(HMAC_KEY, header, { method: "POST", path, body }).ok);
  });

  afterAll(async () => {
    await channel.close();
    if (!prisma) return;
    await prisma.campaign.deleteMany({ where: { id: { in: created } } }); // cascades communications + events
    await prisma.$disconnect();
  });

  beforeEach(() => {
    channel.state.plan = [];
    channel.state.requests = 0;
    channel.state.badSignatures = 0;
    channel.state.accepted = [];
  });

  async function approvedCampaign() {
    const c = await campaigns.createCampaign({
      name: `dispatch-retry-${randomUUID()}`,
      goal: "test",
      filter: { personas: ["NEW"] },
      messageTemplate: "Hi {name}",
      channel: "SMS",
    });
    created.push(c.id);
    expect(await campaigns.approveCampaign(c.id)).toBe(true);
    return c;
  }

  /** What the channel service does after accepting a batch: post the lifecycle back (here: SENT, final). */
  const emitLifecycles = async () => {
    for (const batch of channel.state.accepted) {
      for (const s of batch) {
        const res = await ingestReceipt({
          communicationId: s.communicationId,
          providerEventId: stableUuid(`${s.communicationId}:SENT`),
          type: "SENT",
          occurredAt: new Date(),
          final: true,
        });
        expect(res.ok).toBe(true);
      }
    }
  };

  const expectOneSentEach = async (campaignId: string) => {
    const comms = await prisma.communication.findMany({ where: { campaignId }, select: { id: true, events: { select: { type: true } } } });
    for (const c of comms) expect(c.events.map((e) => e.type)).toEqual(["SENT"]);
    return comms.length;
  };
  const statusOf = async (id: string) => (await prisma.campaign.findUniqueOrThrow({ where: { id } })).status;

  it("(c) a 503 then a 202 on the retry: each communication is handed over once, accepted once, and gets one lifecycle", async () => {
    const c = await approvedCampaign();
    channel.state.plan = ["503", "202"];

    const result = await campaigns.fireCampaign(c.id);
    const comms = await prisma.communication.count({ where: { campaignId: c.id } });
    expect(result).toEqual({ ok: true, fired: comms });
    expect(channel.state.requests).toBe(2);
    expect(channel.state.badSignatures).toBe(0); // the CRM signs method + path + body the way the channel verifies it
    const handedOver = channel.state.accepted.flat().map((s) => s.communicationId);
    expect(handedOver).toHaveLength(comms);
    expect(new Set(handedOver).size).toBe(comms);
    expect(await prisma.communication.count({ where: { campaignId: c.id, acceptedAt: null } })).toBe(0);
    expect(await statusOf(c.id)).toBe("SENDING");

    await emitLifecycles();
    expect(await expectOneSentEach(c.id)).toBe(comms);
    expect(await statusOf(c.id)).toBe("COMPLETED");
  });

  it("fault injection: the channel accepts but the 202 is lost (timeout) — the retry duplicates the batch, yet each communication ends with ONE lifecycle", async () => {
    const c = await approvedCampaign();
    channel.state.plan = ["accept-then-stall", "202"];

    const result = await campaigns.fireCampaign(c.id);
    const comms = await prisma.communication.count({ where: { campaignId: c.id } });
    expect(result).toEqual({ ok: true, fired: comms });
    expect(channel.state.accepted).toHaveLength(2); // the channel really did get it twice
    expect(await prisma.communication.count({ where: { campaignId: c.id, acceptedAt: null } })).toBe(0);

    // both "lifecycles" come back (as if the channel had not deduped); deterministic ids collapse them
    await emitLifecycles();
    expect(await expectOneSentEach(c.id)).toBe(comms);
    expect(await statusOf(c.id)).toBe("COMPLETED");
  });

  it("receipts that all land before the fire records SENDING still complete the campaign", async () => {
    // e.g. the 202 was slow and every final receipt beat it: the receipt loop saw APPROVED, not SENDING
    const c = await approvedCampaign();
    // two lost acks (≈5.5 s of timeouts + backoff) before the 202: ample time to land every receipt first
    channel.state.plan = ["accept-then-stall", "accept-then-stall", "202"];
    const firing = campaigns.fireCampaign(c.id);
    await expect.poll(() => channel.state.accepted.length, { timeout: 5000 }).toBeGreaterThan(0);
    await emitLifecycles(); // every final receipt arrives while the fire is still waiting on its 202
    expect(await statusOf(c.id)).toBe("APPROVED");

    expect((await firing).ok).toBe(true);
    expect(await statusOf(c.id)).toBe("COMPLETED");
  }, 15_000);
});
