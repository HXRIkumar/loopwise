/**
 * Integration tests for the pg-boss driver against a real Postgres (TEST_DATABASE_URL), with a local
 * fake CRM that records every receipt and checks its HMAC signature. Skipped when TEST_DATABASE_URL is
 * unset so plain `npm test` stays hermetic; run with `npm run test:integration`.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import http from "http";
import type { AddressInfo } from "net";
import { randomUUID } from "crypto";
import { PgBoss } from "pg-boss";
import { parseConfig } from "./config";
import { PgQueueDriver, PGBOSS_SCHEMA, type ReceiptJob } from "./pg-queue";
import { verifySignature, SIGNATURE_HEADER } from "./signing";
import { metrics } from "./state";
import type { BatchJob, SendJob } from "./queue";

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
});
