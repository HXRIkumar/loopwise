/**
 * The channel service's HTTP surface, independent of the queue backend (memory or pg — see queue.ts /
 * pg-queue.ts) so it can be exercised in tests without a listening process:
 *   POST /send · /send/batch → 202-accept, enqueue (the worker drains + emits receipts asynchronously).
 *                              Idempotent per communicationId: a retried or replayed send gets no
 *                              second lifecycle.
 *   POST /stress?count=N     → provision N real communications in the CRM, then drain them (load test)
 *   GET  /health             → liveness: status + queue depth + throughput metrics
 *   GET  /ready              → readiness: queue backend reachable and workers running
 *   GET  /dead-letter        → receipts that exhausted retries (or were permanently rejected)
 *   POST /dead-letter/replay → put every dead letter back on the delivery path
 * Inputs are Zod-validated; POSTs are HMAC-verified when WEBHOOK_SIGNING_SECRET is set (required in
 * production — config.ts refuses to boot without it).
 */
import express from "express";
import { z } from "zod";
import { randomUUID } from "crypto";
import { CHANNELS, crmProvisionUrl, type Config } from "./config";
import type { QueueDriver, SendJob } from "./queue";
import { metrics } from "./state";
import { log } from "./logger";
import { verifySignature, jsonHeaders, SIGNATURE_HEADER } from "./signing";

type RawBodyRequest = express.Request & { rawBody?: Buffer };

const ChannelEnum = z.enum(["WHATSAPP", "SMS", "EMAIL", "RCS"]);
const SendSchema = z.object({
  communicationId: z.string().min(1),
  recipient: z.string().min(1),
  message: z.string().min(1),
  channel: ChannelEnum,
});
// .max(5000) caps TOTAL RECIPIENTS and is validated here, BEFORE acceptBatch chunks them.
const BatchSchema = z.object({ sends: z.array(SendSchema).min(1).max(5000) });

/** Split recipients into fixed-size chunks (the queue unit). */
function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export type AppDeps = {
  config: Config;
  driver: QueueDriver;
  /** Set by the shutdown handler: new work is refused (503) and /ready fails while in-flight jobs finish. */
  lifecycle?: { draining: boolean };
};

export function createApp({ config, driver, lifecycle = { draining: false } }: AppDeps) {
  const app = express();
  const secret = config.webhookSigningSecret;

  // Request id (caller's x-request-id, else a fresh uuid) echoed back so a CRM log line can be matched
  // to ours, plus exactly one access-log line per request.
  app.use((req, res, next) => {
    const incoming = req.get("x-request-id");
    const requestId = incoming && incoming.length <= 200 ? incoming : randomUUID();
    res.setHeader("x-request-id", requestId);
    res.locals.requestId = requestId;
    const { method, path } = req;
    const started = process.hrtime.bigint();
    res.on("finish", () => {
      const latencyMs = Math.round(Number(process.hrtime.bigint() - started) / 1e4) / 100;
      log.info("request", { requestId, method, path, status: res.statusCode, latencyMs });
    });
    next();
  });

  // keep the exact bytes received: the HMAC is over the raw body, not a re-serialized object
  app.use(
    express.json({
      limit: "5mb",
      verify: (req, _res, buf) => {
        (req as RawBodyRequest).rawBody = buf;
      },
    })
  );

  /**
   * Gate for the mutating endpoints: refuse new work while draining, and verify the HMAC signature
   * over method + path + raw body (401 on missing/invalid/stale). With no WEBHOOK_SIGNING_SECRET the
   * service runs in dev mode and accepts unsigned requests — never in production, where the config
   * fails the boot instead.
   */
  if (!secret) log.warn("WEBHOOK_SIGNING_SECRET is not set — accepting unsigned requests and sending unsigned receipts (dev mode)");
  const acceptWork: express.RequestHandler = (req, res, next) => {
    if (lifecycle.draining) return res.status(503).json({ error: "shutting down" });
    if (!secret) return next();
    const signed = { method: req.method, path: req.path, body: (req as RawBodyRequest).rawBody ?? "" };
    const result = verifySignature(secret, req.get(SIGNATURE_HEADER), signed);
    if (!result.ok) {
      log.warn("rejected unsigned/invalid request", { requestId: res.locals.requestId, path: req.path, reason: result.reason });
      return res.status(401).json({ error: "invalid signature" });
    }
    next();
  };

  /**
   * The SINGLE enqueue path. Chunks recipients into batches of config.batchSize and enqueues one
   * BatchJob each (batchId = server-internal uuid, NEVER sent to the CRM). `sendsAccepted` counts
   * RECIPIENTS, not batches. The worker flattens batches back into a bounded recipient pool, so
   * batchSize never affects effective concurrency. Callers pass an already-capped list (the 5000
   * TOTAL-RECIPIENT cap is validated by the endpoint BEFORE chunking). The driver is idempotent per
   * communicationId, so the CRM may safely retry a batch whose 202 it never saw.
   *
   * Resolves with the queue depth for the 202 body — best effort: once enqueue succeeded the work IS
   * accepted, so a failing stats() read must not turn into an error the CRM would retry.
   */
  async function acceptBatch(sends: SendJob[]): Promise<{ queued?: number; queuedBatches?: number }> {
    await driver.enqueue(chunk(sends, config.batchSize).map((group) => ({ batchId: randomUUID(), sends: group })));
    metrics.sendsAccepted += sends.length;
    try {
      const { queued, queuedBatches } = await driver.stats();
      return { queued, queuedBatches };
    } catch (e) {
      log.warn("queue depth unavailable after enqueue", { error: e instanceof Error ? e.message : String(e) });
      return {};
    }
  }

  function queueUnavailable(res: express.Response, e: unknown) {
    log.error("queue unavailable", { requestId: res.locals.requestId, error: e instanceof Error ? e.message : String(e) });
    res.status(503).json({ error: "queue unavailable" });
  }

  // ---- POST /send : accept a single send, 202 immediately, enqueue ----
  app.post("/send", acceptWork, async (req, res) => {
    const parsed = SendSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation failed", issues: parsed.error.flatten() });
    }
    try {
      res.status(202).json({ accepted: true, ...(await acceptBatch([parsed.data])) });
    } catch (e) {
      queueUnavailable(res, e);
    }
  });

  // ---- POST /send/batch : a campaign of N, independent per-recipient timelines ----
  app.post("/send/batch", acceptWork, async (req, res) => {
    const parsed = BatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation failed", issues: parsed.error.flatten() });
    }
    try {
      // accepted = RECIPIENTS; queued = recipients waiting; queuedBatches = batches in queue
      res.status(202).json({ accepted: parsed.data.sends.length, ...(await acceptBatch(parsed.data.sends)) });
    } catch (e) {
      queueUnavailable(res, e);
    }
  });

  // ---- POST /stress?count=N : provision N real comms in the CRM, then drain them ----
  app.post("/stress", acceptWork, async (req, res) => {
    const count = Math.max(1, Math.min(5000, Number(req.query.count ?? req.body?.count ?? 1000)));
    let provisioned: { sends: SendJob[]; campaignId: string };
    try {
      const body = JSON.stringify({ count });
      const provisionUrl = crmProvisionUrl(config.crmReceiptsUrl);
      const provisionRes = await fetch(provisionUrl, {
        method: "POST",
        headers: jsonHeaders(provisionUrl, body, secret),
        body,
      });
      if (!provisionRes.ok) {
        const text = await provisionRes.text();
        return res.status(502).json({ error: "CRM provisioning failed", status: provisionRes.status, detail: text.slice(0, 300) });
      }
      provisioned = (await provisionRes.json()) as typeof provisioned;
    } catch (e) {
      return res.status(502).json({ error: "could not reach CRM", detail: e instanceof Error ? e.message : String(e) });
    }
    const { sends, campaignId } = provisioned;
    try {
      const depth = await acceptBatch(sends); // count already clamped to <= 5000 above, before chunking
      log.info("stress test enqueued", { count: sends.length, campaignId });
      res.status(202).json({ accepted: sends.length, campaignId, ...depth });
    } catch (e) {
      queueUnavailable(res, e);
    }
  });

  // ---- GET /dead-letter : receipts that exhausted retries ----
  app.get("/dead-letter", async (_req, res) => {
    try {
      res.json(await driver.deadLetters());
    } catch (e) {
      queueUnavailable(res, e);
    }
  });

  // ---- POST /dead-letter/replay : re-deliver every dead letter (signed, like every mutating call) ----
  // The recovery path once the cause is fixed — e.g. receipts the CRM 401'd during a secret rotation.
  app.post("/dead-letter/replay", acceptWork, async (_req, res) => {
    try {
      const { replayed } = await driver.replayDeadLetters();
      log.info("dead-letter replay requested", { requestId: res.locals.requestId, replayed });
      res.status(202).json({ replayed });
    } catch (e) {
      queueUnavailable(res, e);
    }
  });

  // ---- GET /health : liveness — 200 while the process is up, even if the queue backend is not ----
  app.get("/health", async (_req, res) => {
    const base = { crmReceiptsUrl: config.crmReceiptsUrl, channels: CHANNELS, queueDriver: driver.kind, metrics };
    try {
      const stats = await driver.stats();
      res.json({
        status: "ok",
        queued: stats.queued, // recipients waiting (not yet started)
        queuedBatches: stats.queuedBatches, // batches currently in the queue
        ...base,
        deadLetterSize: stats.deadLetterSize,
        ...(stats.queues ? { queues: stats.queues } : {}),
      });
    } catch (e) {
      res.json({ status: "degraded", ...base, error: e instanceof Error ? e.message : String(e) });
    }
  });

  // ---- GET /ready : readiness — take this instance out of rotation while the queue can't accept work ----
  app.get("/ready", async (_req, res) => {
    const ready = !lifecycle.draining && (await driver.ready());
    res.status(ready ? 200 : 503).json({ ready, queueDriver: driver.kind, draining: lifecycle.draining });
  });

  app.get("/", (_req, res) => {
    res.json({
      service: "channel-service",
      description: "Simulated channel-aware delivery pipeline.",
      endpoints: [
        "POST /send",
        "POST /send/batch",
        "POST /stress?count=N",
        "GET /health",
        "GET /ready",
        "GET /dead-letter",
        "POST /dead-letter/replay",
      ],
    });
  });

  return app;
}
