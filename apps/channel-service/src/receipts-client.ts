/**
 * Receipt client — delivers each simulated lifecycle event back to the CRM as a webhook
 * (POST /api/receipts), HMAC-signed when WEBHOOK_SIGNING_SECRET is set. `attemptReceipt` is ONE
 * classified attempt, shared by both queue drivers; the pg driver lets pg-boss own retries and the
 * dead-letter queue. `deliverReceipt` is the in-memory driver's path: retries with exponential
 * backoff, dead-letters on permanent failure (so nothing is silently lost), and gates concurrency
 * with a bounded in-flight semaphore so a campaign-sized burst of timers can't stampede the CRM's DB
 * pool. The CRM side is idempotent (unique providerEventId), so a retried receipt is safe.
 */
import { CONFIG, RETRY_BACKOFFS_MS, type Channel, type Config } from "./config";
import type { SimEvent } from "./simulator";
import { jsonHeaders } from "./signing";
import { log } from "./logger";
import { metrics, countStatus, pushDeadLetter } from "./state";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Bounded-concurrency gate: at most CONFIG.receiptConcurrency receipt callbacks are in flight at
// once. Event timers fire unbounded (one per lifecycle stage); without this, a campaign-sized
// burst stampedes the CRM and exhausts its DB connection pool. Backpressure here keeps the callback
// rate at what the CRM can actually serve.
let inFlight = 0;
const waiters: Array<() => void> = [];
async function acquireSlot(): Promise<void> {
  if (inFlight < CONFIG.receiptConcurrency) {
    inFlight++;
    return;
  }
  await new Promise<void>((resolve) => waiters.push(resolve));
  inFlight++;
}
function releaseSlot(): void {
  inFlight--;
  waiters.shift()?.();
}

/**
 * Most 4xx won't change on retry — don't waste attempts. The exceptions: 408/429 (load), and 401/403,
 * which mean the CRM rejected our signature — a secret rotated on one side first, or clock skew.
 * That is an operator fix away, not a bad receipt, so back off and retry; if it outlasts the retries,
 * the receipt waits in the dead-letter queue for POST /dead-letter/replay.
 */
export function isRetryable(status: number): boolean {
  if (status >= 500) return true;
  if (status === 408 || status === 429) return true;
  if (status === 401 || status === 403) return true;
  return false;
}

export type ReceiptTarget = Pick<Config, "crmReceiptsUrl" | "requestTimeoutMs" | "webhookSigningSecret">;

export type AttemptResult =
  | { outcome: "ok" }
  | { outcome: "retryable" | "permanent"; error: string; status?: number };

/** One POST to the CRM, classified: ok, retryable (5xx/401/403/408/429/network/timeout) or permanent (other 4xx). */
export async function attemptReceipt(
  target: ReceiptTarget,
  communicationId: string,
  event: SimEvent
): Promise<AttemptResult> {
  // the receipt contract — exactly these five fields
  const body = JSON.stringify({
    communicationId,
    providerEventId: event.providerEventId,
    type: event.type,
    occurredAt: event.occurredAt,
    final: event.final,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), target.requestTimeoutMs);
  try {
    const res = await fetch(target.crmReceiptsUrl, {
      method: "POST",
      headers: jsonHeaders(target.crmReceiptsUrl, body, target.webhookSigningSecret),
      body,
      signal: controller.signal,
    });
    if (res.ok) return { outcome: "ok" };
    return { outcome: isRetryable(res.status) ? "retryable" : "permanent", error: `HTTP ${res.status}`, status: res.status };
  } catch (e) {
    const error = e instanceof Error ? (e.name === "AbortError" ? "timeout" : e.message) : "network error";
    return { outcome: "retryable", error };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * In-memory driver: deliver one receipt with up to 4 retries on transient failure (exp backoff
 * 0.5/1/2/4s). A permanent 4xx or exhausted retries → dead-letter (so nothing is silently lost).
 */
export async function deliverReceipt(
  communicationId: string,
  channel: Channel,
  event: SimEvent
): Promise<void> {
  await acquireSlot();
  try {
  let attempt = 0;
  let lastError = "";

  while (attempt <= RETRY_BACKOFFS_MS.length) {
    const result = await attemptReceipt(CONFIG, communicationId, event);
    if (result.outcome === "ok") {
      metrics.eventsDeliveredOk++;
      countStatus(event.type);
      return;
    }
    lastError = result.error;
    if (result.outcome === "permanent") {
      log.warn("receipt rejected (permanent)", { communicationId, type: event.type, status: result.status });
      break;
    }

    if (attempt < RETRY_BACKOFFS_MS.length) {
      const backoff = RETRY_BACKOFFS_MS[attempt];
      metrics.eventsRetried++;
      log.warn("receipt failed, retrying", { communicationId, type: event.type, attempt: attempt + 1, backoffMs: backoff, error: lastError });
      await sleep(backoff);
    }
    attempt++;
  }

  // exhausted / permanent → dead-letter
  metrics.eventsDeadLettered++;
  pushDeadLetter({
    communicationId,
    channel,
    event,
    attempts: attempt,
    lastError,
    failedAt: new Date().toISOString(),
  });
  log.error("receipt dead-lettered", { communicationId, type: event.type, lastError });
  } finally {
    releaseSlot();
  }
}
