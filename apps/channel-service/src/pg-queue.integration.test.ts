/**
 * Integration tests for the pg-boss driver against a real Postgres (TEST_DATABASE_URL), with a local
 * fake CRM that records every receipt and checks its HMAC signature. Skipped when TEST_DATABASE_URL is
 * unset so plain `npm test` stays hermetic; run with `npm run test:integration`.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import http from "http";
import type { AddressInfo } from "net";
import type { Server } from "http";
import { randomUUID } from "crypto";
import { PgBoss } from "pg-boss";
import { parseConfig, type Config } from "./config";
import { createApp } from "./app";
import { PgQueueDriver, PGBOSS_SCHEMA, type ReceiptJob } from "./pg-queue";
import { providerEventId } from "./simulator";
import { signatureHeader, verifySignature, SIGNATURE_HEADER } from "./signing";
import { metrics } from "./state";
import type { BatchJob, QueueDriver, SendJob } from "./queue";

const DB_URL = process.env.TEST_DATABASE_URL;
const SECRET = "whsec_integration";

type Receipt = { communicationId: string; providerEventId: string; type: string; occurredAt: string; final: boolean };

/** Fake CRM: records each POSTed receipt (and whether its signature verified); status per receipt is configurable. */
function startFakeCrm() {
  const received: Array<{ receipt: Receipt; signed: boolean }> = [];
  let respond: (r: Receipt) => number = () => 200;
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks);
      const receipt = JSON.parse(raw.toString()) as Receipt;
      const signed = { method: req.method!, path: new URL(req.url!, "http://crm").pathname, body: raw };
      received.push({ receipt, signed: verifySignature(SECRET, req.headers[SIGNATURE_HEADER] as string, signed).ok });
      res.writeHead(respond(receipt)).end();
    });
  });
  return {
    received,
    respondWith: (fn: typeof respond) => (respond = fn),
    listen: () => new Promise<string>((r) => server.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${(server.address() as AddressInfo).port}`))),
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

async function waitFor(what: string, check: () => boolean | Promise<boolean>, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const makeSends = (prefix: string, n: number): SendJob[] =>
  Array.from({ length: n }, (_, i) => ({ communicationId: `${prefix}-${i}`, recipient: `r${i}`, message: "m", channel: "WHATSAPP" }));

const toBatches = (sends: SendJob[], size: number): BatchJob[] => {
  const out: BatchJob[] = [];
  for (let i = 0; i < sends.length; i += size) out.push({ batchId: randomUUID(), sends: sends.slice(i, i + size) });
  return out;
};

const receiptJob = (communicationId: string, delayMs = 0): ReceiptJob => ({
  communicationId,
  channel: "SMS",
  event: { providerEventId: randomUUID(), type: "DELIVERED", occurredAt: new Date().toISOString(), final: true, delayMs },
});

describe.skipIf(!DB_URL)("pg-boss driver (integration, real Postgres)", () => {
  const crm = startFakeCrm();
  let crmUrl = "";
  const running: PgQueueDriver[] = [];

  const config = (env: Record<string, string> = {}) =>
    parseConfig({
      DATABASE_URL: DB_URL,
      CRM_RECEIPTS_URL: `${crmUrl}/api/receipts`,
      WEBHOOK_SIGNING_SECRET: SECRET,
      EVENT_DELAY_MIN_MS: "50",
      EVENT_DELAY_MAX_MS: "300",
      RECEIPT_RETRY_LIMIT: "2",
      RECEIPT_RETRY_DELAY_SECONDS: "0",
      RECEIPT_RETRY_BACKOFF: "false",
      QUEUE_POLL_INTERVAL_SECONDS: "0.5",
      ...env,
    });
  const start = async (env?: Record<string, string>, opts?: { work?: boolean }) => {
    const driver = await PgQueueDriver.start(config(env), opts);
    running.push(driver);
    return driver;
  };
  const stop = async (driver: PgQueueDriver) => {
    running.splice(running.indexOf(driver), 1);
    await driver.stop();
  };
  const postsFor = (prefix: string) => crm.received.filter((r) => r.receipt.communicationId.startsWith(prefix));
  const finalsFor = (prefix: string) => new Set(postsFor(prefix).filter((r) => r.receipt.final).map((r) => r.receipt.communicationId));
  const receiptsDrained = async (driver: PgQueueDriver) => {
    const q = (await driver.stats()).queues!;
    return q["send-batch"].queued + q["send-batch"].active + q.receipt.queued + q.receipt.active === 0;
  };

  // The real HTTP surface on top of a pg driver — what the CRM actually talks to.
  const servers: Server[] = [];
  const serveApp = async (driver: QueueDriver, cfg: Config = config()) => {
    const server = createApp({ config: cfg, driver }).listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    servers.push(server);
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  /** A signed POST, signed fresh per call like the CRM's sendBatchToChannel. */
  const signedPost = (base: string, path: string, body: string, init: { signature?: string; signal?: AbortSignal } = {}) =>
    fetch(`${base}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [SIGNATURE_HEADER]: init.signature ?? signatureHeader(SECRET, { method: "POST", path, body }),
      },
      body,
      signal: init.signal,
    });
  /** Exactly one lifecycle per communication: one SENT, one final, one POST per stage, every id = hash(comm, stage). */
  const expectOneLifecycleEach = (communicationIds: string[]) => {
    for (const id of communicationIds) {
      const mine = crm.received.filter((r) => r.receipt.communicationId === id).map((r) => r.receipt);
      expect(mine.filter((r) => r.type === "SENT"), id).toHaveLength(1);
      expect(mine.filter((r) => r.final), id).toHaveLength(1);
      expect(new Set(mine.map((r) => r.type)).size, id).toBe(mine.length);
      for (const r of mine) expect(r.providerEventId).toBe(providerEventId(id, r.type as Parameters<typeof providerEventId>[1]));
    }
  };

  beforeAll(async () => {
    // this suite wipes pg-boss jobs, so never let it near a real database
    if (!/test/i.test(new URL(DB_URL!).pathname)) throw new Error("TEST_DATABASE_URL must name a disposable *test* database");
    crmUrl = await crm.listen();
    const admin = new PgBoss({ connectionString: DB_URL, schema: PGBOSS_SCHEMA, supervise: false, schedule: false });
    admin.on("error", () => {});
    await admin.start();
    await admin.deleteAllJobs();
    await admin.stop({ graceful: false });
  });
  afterEach(async () => {
    crm.respondWith(() => 200);
    for (const s of servers.splice(0)) {
      s.closeAllConnections();
      s.close();
    }
    await Promise.all(running.splice(0).map((d) => d.stop()));
  });
  afterAll(() => crm.close());

  it("(a) runs a batch through the worker and POSTs every lifecycle receipt to the CRM, signed", async () => {
    const driver = await start();
    const scheduledBefore = metrics.eventsScheduled;
    const sends = makeSends(`a-${randomUUID().slice(0, 8)}`, 12);
    const prefix = sends[0].communicationId.slice(0, -2);

    await driver.enqueue(toBatches(sends, 5));
    await waitFor("a final receipt for every recipient", () => finalsFor(prefix).size === sends.length);
    await waitFor("the receipt queue to drain", () => receiptsDrained(driver));

    const posts = postsFor(prefix);
    expect(posts.length).toBe(metrics.eventsScheduled - scheduledBefore); // one POST per scheduled event
    expect(new Set(posts.map((p) => p.receipt.providerEventId)).size).toBe(posts.length); // no duplicates
    expect(posts.every((p) => p.signed)).toBe(true);
    for (const s of sends) {
      const mine = posts.filter((p) => p.receipt.communicationId === s.communicationId);
      expect(mine.filter((p) => p.receipt.type === "SENT")).toHaveLength(1);
      expect(mine.filter((p) => p.receipt.final)).toHaveLength(1);
      expect(Object.keys(mine[0].receipt).sort()).toEqual(["communicationId", "final", "occurredAt", "providerEventId", "type"]);
    }
  });

  it("(b) survives a restart: queued batches and not-yet-due receipts are delivered by a fresh instance", async () => {
    // 1) accepted but never processed: a producer-only instance enqueues, then goes away
    const producer = await start({}, { work: false });
    const queuedSends = makeSends(`b1-${randomUUID().slice(0, 8)}`, 6);
    const queuedPrefix = queuedSends[0].communicationId.slice(0, -2);
    await producer.enqueue(toBatches(queuedSends, 4));
    await stop(producer);

    // 2) processed, but every receipt still waiting out its delay when the instance stops
    const slow = await start({ EVENT_DELAY_MIN_MS: "1500", EVENT_DELAY_MAX_MS: "2000" });
    const scheduledSends = makeSends(`b2-${randomUUID().slice(0, 8)}`, 4);
    const scheduledPrefix = scheduledSends[0].communicationId.slice(0, -2);
    await slow.enqueue(toBatches(scheduledSends, 4));
    await waitFor("the batch to be processed into deferred receipts", async () => {
      const q = (await slow.stats()).queues!;
      return q["send-batch"].queued + q["send-batch"].active === 0 && q.receipt.queued > 0;
    });
    await stop(slow);

    expect(postsFor(queuedPrefix)).toHaveLength(0);
    expect(postsFor(scheduledPrefix)).toHaveLength(0);

    await start(); // a fresh instance picks everything up from Postgres
    await waitFor("receipts for the never-processed batch", () => finalsFor(queuedPrefix).size === queuedSends.length);
    await waitFor("the deferred receipts", () => finalsFor(scheduledPrefix).size === scheduledSends.length);
  });

  it("(c) retries a 500 up to RECEIPT_RETRY_LIMIT, then dead-letters it", async () => {
    crm.respondWith(() => 500);
    const driver = await start();
    const before = { retried: metrics.eventsRetried, dead: metrics.eventsDeadLettered };
    const job = receiptJob(`c-${randomUUID()}`);

    await driver.enqueueReceipts([job]);
    await waitFor("the receipt to reach the DLQ", async () =>
      (await driver.deadLetters()).items.some((d) => d.event.providerEventId === job.event.providerEventId)
    );

    expect(postsFor(job.communicationId)).toHaveLength(3); // 1 attempt + 2 retries
    const dead = (await driver.deadLetters()).items.find((d) => d.event.providerEventId === job.event.providerEventId)!;
    expect(dead).toMatchObject({ communicationId: job.communicationId, channel: "SMS", attempts: 3, lastError: "HTTP 500" });
    expect(metrics.eventsRetried - before.retried).toBe(2);
    expect(metrics.eventsDeadLettered - before.dead).toBe(1);
  });

  it("(d) dead-letters a permanent 400 immediately, without retrying", async () => {
    crm.respondWith(() => 400);
    const driver = await start();
    const job = receiptJob(`d-${randomUUID()}`);

    await driver.enqueueReceipts([job]);
    await waitFor("the receipt to reach the DLQ", async () =>
      (await driver.deadLetters()).items.some((d) => d.event.providerEventId === job.event.providerEventId)
    );
    await sleep(1000); // a retry would land well inside this window

    expect(postsFor(job.communicationId)).toHaveLength(1);
    const dead = (await driver.deadLetters()).items.find((d) => d.event.providerEventId === job.event.providerEventId)!;
    expect(dead).toMatchObject({ attempts: 1, lastError: "HTTP 400" });
  });

  it("(e) never delivers the same providerEventId twice, even if it is enqueued again", async () => {
    const driver = await start();
    const job = receiptJob(`e-${randomUUID()}`, 300);

    await driver.enqueueReceipts([job]);
    await driver.enqueueReceipts([job]); // duplicate while still pending
    await waitFor("the receipt to be delivered", () => postsFor(job.communicationId).length > 0);
    await waitFor("the receipt queue to drain", () => receiptsDrained(driver));
    await driver.enqueueReceipts([{ ...job, event: { ...job.event, delayMs: 0 } }]); // duplicate after completion
    await sleep(1000);

    expect(postsFor(job.communicationId)).toHaveLength(1);
  });

  it("(f) duplicate /send/batch — a CRM retry, a replay of the same signed request, a re-fire overlap — yields one lifecycle per communication", async () => {
    const driver = await start();
    const base = await serveApp(driver);
    const prefix = `f-${randomUUID().slice(0, 8)}`;
    const all = makeSends(prefix, 15);
    const before = { scheduled: metrics.eventsScheduled, skipped: metrics.duplicateSendsSkipped };

    const first = JSON.stringify({ sends: all.slice(0, 10) });
    const signature = signatureHeader(SECRET, { method: "POST", path: "/send/batch", body: first });
    expect((await signedPost(base, "/send/batch", first, { signature })).status).toBe(202);
    // the identical signed request again, inside the 300 s window (a replay, or a retry that reused it)
    expect((await signedPost(base, "/send/batch", first, { signature })).status).toBe(202);
    // a later fire re-sending rows 5-9 (claim expired before acceptance was recorded) with 5 new ones
    expect((await signedPost(base, "/send/batch", JSON.stringify({ sends: all.slice(5) }))).status).toBe(202);

    await waitFor("a final receipt for every communication", () => finalsFor(prefix).size === all.length);
    await waitFor("the queues to drain", () => receiptsDrained(driver));

    expectOneLifecycleEach(all.map((s) => s.communicationId));
    expect(postsFor(prefix).length).toBe(metrics.eventsScheduled - before.scheduled); // only one lifecycle was ever scheduled
    expect(metrics.duplicateSendsSkipped - before.skipped).toBe(15); // 10 replayed + 5 overlapping
  });

  it("(g) fault injection: the CRM's call times out AFTER the channel accepted, the CRM retries → one lifecycle per communication", async () => {
    const driver = await start();
    // Delay the 202 past the client's timeout, AFTER the batch is durably enqueued (the depth read
    // comes after enqueue) — the classic lost-ack: the CRM can't tell this from a failed send.
    let stalls = 1;
    const stallingAck: QueueDriver = {
      kind: driver.kind,
      enqueue: (batches) => driver.enqueue(batches),
      stats: async () => {
        if (stalls-- > 0) await sleep(1500);
        return driver.stats();
      },
      deadLetters: () => driver.deadLetters(),
      replayDeadLetters: () => driver.replayDeadLetters(),
      ready: () => driver.ready(),
      stop: () => driver.stop(),
    };
    const base = await serveApp(stallingAck);
    const prefix = `g-${randomUUID().slice(0, 8)}`;
    const sends = makeSends(prefix, 8);
    const body = JSON.stringify({ sends });
    const skippedBefore = metrics.duplicateSendsSkipped;

    await expect(signedPost(base, "/send/batch", body, { signal: AbortSignal.timeout(300) })).rejects.toMatchObject({ name: "TimeoutError" });
    const retry = await signedPost(base, "/send/batch", body, { signal: AbortSignal.timeout(5000) });
    expect(retry.status).toBe(202);

    await waitFor("a final receipt for every communication", () => finalsFor(prefix).size === sends.length);
    await waitFor("the queues to drain", () => receiptsDrained(driver));

    expectOneLifecycleEach(sends.map((s) => s.communicationId));
    expect(metrics.duplicateSendsSkipped - skippedBefore).toBe(sends.length); // the retry was accepted and fully deduped
  });

  it("(h) a CRM 401 is retried with backoff, not dead-lettered on the first answer, and POST /dead-letter/replay redelivers it", async () => {
    crm.respondWith(() => 401); // e.g. the secret was rotated on the CRM first
    const driver = await start();
    const base = await serveApp(driver);
    const job = receiptJob(`h-${randomUUID()}`);

    await driver.enqueueReceipts([job]);
    const inDlq = async () => (await driver.deadLetters()).items.some((d) => d.event.providerEventId === job.event.providerEventId);
    await waitFor("the receipt to reach the DLQ after its retries", inDlq);
    expect(postsFor(job.communicationId)).toHaveLength(3); // 1 attempt + 2 retries — not dead-lettered on the first 401
    expect((await driver.deadLetters()).items.find((d) => d.event.providerEventId === job.event.providerEventId)).toMatchObject({
      attempts: 3,
      lastError: "HTTP 401",
    });

    crm.respondWith(() => 200); // the operator fixes the secret, then replays
    expect((await signedPost(base, "/dead-letter/replay", "{}", {})).status).toBe(202);
    await waitFor("the replayed receipt to land", () => postsFor(job.communicationId).length === 4);
    await waitFor("the receipt queue to drain", () => receiptsDrained(driver));

    expect(await inDlq()).toBe(false);
    expect(postsFor(job.communicationId).map((p) => p.receipt.providerEventId)).toEqual(Array(4).fill(job.event.providerEventId));
    // replaying an empty DLQ is a no-op
    const again = await signedPost(base, "/dead-letter/replay", "{}");
    expect(await again.json()).toEqual({ replayed: 0 });
  });
});
