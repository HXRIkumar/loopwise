import { buildTimeline } from "./simulator";
import { deliverReceipt } from "./receipts-client";
import { metrics } from "./state";
import { log } from "./logger";
import type { Channel } from "./config";

export type SendJob = {
  communicationId: string;
  recipient: string;
  message: string;
  channel: Channel;
};

/**
 * The queue unit: a BATCH of recipients (not a single send). `batchId` is a server-generated uuid,
 * used only for internal logging/grouping — it is NEVER included in any CRM-facing payload (the
 * receipt contract is unchanged). campaignId is deliberately OMITTED: it isn't in the /send/batch
 * request body, and each SendJob is self-contained (carries its own communicationId), so a batch
 * needs no campaign context. The worker flattens batches into a shared bounded recipient pool, so
 * effective recipient concurrency stays <= workerConcurrency regardless of how big a batch is.
 */
export type BatchJob = {
  batchId: string;
  sends: SendJob[];
};

/** Plain in-memory FIFO. At scale this is BullMQ/SQS — see README tradeoffs. */
export class Queue<T> {
  private items: T[] = [];
  enqueue(item: T) {
    this.items.push(item);
  }
  dequeue(): T | undefined {
    return this.items.shift();
  }
  get size() {
    return this.items.length;
  }
  /** Read-only snapshot of queued items (observability only — does not mutate the queue). */
  snapshot(): readonly T[] {
    return [...this.items];
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const between = (min: number, max: number) => min + Math.random() * (max - min);

/**
 * Process ONE recipient: model a small accept latency, build its lifecycle timeline, and schedule
 * each event as an independent timer that POSTs a receipt back to the CRM. Extracted verbatim from
 * the worker's old per-job body so a batch can REUSE it per recipient — `buildTimeline` (simulator.ts)
 * and `deliverReceipt` (receipts-client.ts) are called unchanged. Exactly one timeline per recipient,
 * so the number of Communication/CommunicationEvent rows is identical to before.
 */
export async function processRecipient(job: SendJob): Promise<void> {
  await sleep(between(5, 25)); // simulated channel-accept latency
  const timeline = buildTimeline(job.channel);
  metrics.eventsScheduled += timeline.length;

  for (const ev of timeline) {
    setTimeout(() => {
      void deliverReceipt(job.communicationId, job.channel, ev);
    }, ev.delayMs);
  }

  log.info("message sent → lifecycle scheduled", {
    communicationId: job.communicationId,
    channel: job.channel,
    events: timeline.map((e) => e.type).join(">"),
  });
}

/**
 * Long-running worker that drains a queue of BATCHES while bounding EFFECTIVE recipient concurrency.
 * It FLATTENS each dequeued batch's recipients into a shared pending pool and runs at most
 * `concurrency` of them at a time — `active` counts in-flight RECIPIENTS, never batches — so a batch
 * of any size can never widen concurrency past `concurrency` (identical bound to the old one-send-
 * per-job worker). The per-recipient task is injectable (defaults to `processRecipient`) so the
 * concurrency bound can be unit-tested deterministically without real timers/network.
 *
 * A persistent worker like this is exactly what serverless is bad at (no place to hold the queue or
 * the timers) — the reason the delivery pipeline is its own service.
 */
export class DeliveryWorker {
  private active = 0; // in-flight RECIPIENTS (not batches)
  private pending: SendJob[] = []; // recipients flattened from dequeued batches, not yet started
  constructor(
    private queue: Queue<BatchJob>,
    private concurrency: number,
    private run: (job: SendJob) => Promise<void> = processRecipient
  ) {}

  /** Call after enqueuing to wake the pump. */
  notify() {
    this.pump();
  }

  /**
   * Recipients accepted but NOT yet started — the flattened pending pool plus those still inside
   * queued batches (excludes in-flight). Observability only; does not affect scheduling.
   */
  pendingRecipients(): number {
    return this.pending.length + this.queue.snapshot().reduce((n, b) => n + b.sends.length, 0);
  }

  private pump() {
    while (this.active < this.concurrency) {
      if (this.pending.length === 0) {
        const batch = this.queue.dequeue();
        if (!batch) break; // nothing left to flatten
        this.pending.push(...batch.sends);
        continue;
      }
      const job = this.pending.shift()!;
      this.active++;
      this.run(job).finally(() => {
        this.active--;
        this.pump();
      });
    }
  }
}
