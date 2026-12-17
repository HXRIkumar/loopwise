/**
 * Channel service — the delivery pipeline, deliberately its OWN process. A serverless function can't
 * hold an in-memory queue, a long-running worker, or the lifecycle timers this needs, so delivery
 * lives here while the CRM stays stateless. The HTTP surface:
 *   POST /send · /send/batch → 202-accept, enqueue (the worker drains + emits receipts asynchronously)
 *   POST /stress?count=N     → provision N real communications in the CRM, then drain them (load test)
 *   GET  /health             → status + queue depth + throughput metrics
 *   GET  /dead-letter        → receipts that exhausted retries
 * Inputs are Zod-validated; the queue + worker live in queue.ts, the receipt callbacks in receipts-client.ts.
 */
import "dotenv/config";
import express from "express";
import { z } from "zod";
import { randomUUID } from "crypto";
import { CONFIG, CHANNELS, crmProvisionUrl, type Channel } from "./config";
import { Queue, DeliveryWorker, type SendJob, type BatchJob } from "./queue";
import { metrics, deadLetter } from "./state";
import { log } from "./logger";
import { verifySignature, jsonHeaders, SIGNATURE_HEADER } from "./signing";

const app = express();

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
 * Incoming signature check for the mutating endpoints (401 on missing/invalid/stale). With no
 * WEBHOOK_SIGNING_SECRET the service runs in dev mode and accepts unsigned requests.
 */
type RawBodyRequest = express.Request & { rawBody?: Buffer };
const secret = CONFIG.webhookSigningSecret;
if (!secret) log.warn("WEBHOOK_SIGNING_SECRET is not set — accepting unsigned requests and sending unsigned receipts (dev mode)");
const requireSignature: express.RequestHandler = (req, res, next) => {
  if (!secret) return next();
  const result = verifySignature(secret, req.get(SIGNATURE_HEADER), (req as RawBodyRequest).rawBody ?? "");
  if (!result.ok) {
    log.warn("rejected unsigned/invalid request", { requestId: res.locals.requestId, path: req.path, reason: result.reason });
    return res.status(401).json({ error: "invalid signature" });
  }
  next();
};

const queue = new Queue<BatchJob>();
const worker = new DeliveryWorker(queue, CONFIG.workerConcurrency);

const ChannelEnum = z.enum(["WHATSAPP", "SMS", "EMAIL", "RCS"]);
const SendSchema = z.object({
  communicationId: z.string().min(1),
  recipient: z.string().min(1),
  message: z.string().min(1),
  channel: ChannelEnum,
});

/** Split recipients into fixed-size chunks (the queue unit). */
function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * The SINGLE enqueue path. Chunks recipients into batches of CONFIG.batchSize and enqueues one
 * BatchJob each (batchId = server-internal uuid, NEVER sent to the CRM). `sendsAccepted` counts
 * RECIPIENTS, not batches — unchanged from before. The worker flattens batches back into a bounded
 * recipient pool, so batchSize never affects effective concurrency. Callers pass an already-capped
 * list (the 5000 TOTAL-RECIPIENT cap is validated by the endpoint BEFORE chunking).
 */
function acceptBatch(sends: SendJob[]) {
  for (const group of chunk(sends, CONFIG.batchSize)) {
    metrics.sendsAccepted += group.length;
    queue.enqueue({ batchId: randomUUID(), sends: group });
  }
}

// ---- POST /send : accept a single send, 202 immediately, enqueue ----
app.post("/send", requireSignature, (req, res) => {
  const parsed = SendSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "validation failed", issues: parsed.error.flatten() });
  }
  acceptBatch([parsed.data]);
  worker.notify();
  res.status(202).json({ accepted: true, queued: worker.pendingRecipients(), queuedBatches: queue.size });
});

// ---- POST /send/batch : a campaign of N, independent per-recipient timelines ----
// .max(5000) caps TOTAL RECIPIENTS and is validated here, BEFORE acceptBatch chunks them.
const BatchSchema = z.object({ sends: z.array(SendSchema).min(1).max(5000) });
app.post("/send/batch", requireSignature, (req, res) => {
  const parsed = BatchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: "validation failed", issues: parsed.error.flatten() });
  }
  acceptBatch(parsed.data.sends);
  worker.notify();
  // accepted = RECIPIENTS (unchanged); queued = recipients waiting; queuedBatches = batches in queue
  res.status(202).json({ accepted: parsed.data.sends.length, queued: worker.pendingRecipients(), queuedBatches: queue.size });
});

// ---- POST /stress?count=N : provision N real comms in the CRM, then drain them ----
app.post("/stress", requireSignature, async (req, res) => {
  const count = Math.max(1, Math.min(5000, Number(req.query.count ?? req.body?.count ?? 1000)));
  try {
    const body = JSON.stringify({ count });
    const provisionRes = await fetch(crmProvisionUrl(), {
      method: "POST",
      headers: jsonHeaders(body, secret),
      body,
    });
    if (!provisionRes.ok) {
      const text = await provisionRes.text();
      return res.status(502).json({ error: "CRM provisioning failed", status: provisionRes.status, detail: text.slice(0, 300) });
    }
    const { sends, campaignId } = (await provisionRes.json()) as {
      sends: SendJob[];
      campaignId: string;
    };
    acceptBatch(sends); // count already clamped to <= 5000 above, before chunking
    worker.notify();
    log.info("stress test enqueued", { count: sends.length, campaignId });
    res.status(202).json({ accepted: sends.length, campaignId, queued: worker.pendingRecipients(), queuedBatches: queue.size });
  } catch (e) {
    res.status(502).json({ error: "could not reach CRM", detail: e instanceof Error ? e.message : String(e) });
  }
});

// ---- GET /dead-letter : receipts that exhausted retries ----
app.get("/dead-letter", (_req, res) => {
  res.json({ count: deadLetter.length, items: deadLetter });
});

// ---- GET /health : queue depth + throughput metrics ----
app.get("/health", (_req, res) => {
  res.json({
    status: "ok",
    queued: worker.pendingRecipients(), // recipients waiting (not yet started)
    queuedBatches: queue.size, // batches currently in the queue
    crmReceiptsUrl: CONFIG.crmReceiptsUrl,
    channels: CHANNELS,
    metrics,
    deadLetterSize: deadLetter.length,
  });
});

app.get("/", (_req, res) => {
  res.json({
    service: "channel-service",
    description: "Simulated channel-aware delivery pipeline.",
    endpoints: ["POST /send", "POST /send/batch", "POST /stress?count=N", "GET /health", "GET /dead-letter"],
  });
});

app.listen(CONFIG.port, () => {
  log.info(`channel-service listening on :${CONFIG.port}`, {
    crmReceiptsUrl: CONFIG.crmReceiptsUrl,
    concurrency: CONFIG.workerConcurrency,
  });
});

export { app };
