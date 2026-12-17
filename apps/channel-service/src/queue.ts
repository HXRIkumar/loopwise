import { buildTimeline, type SimEvent } from "./simulator";
import { deliverReceipt } from "./receipts-client";
import { metrics, deadLetter, type DeadLetter } from "./state";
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
 * Take ONE recipient up to its lifecycle plan: model a small accept latency and build its timeline.
 * Exactly one timeline per recipient, so the number of Communication/CommunicationEvent rows is
 * identical to before. Shared by both drivers — they differ only in how each event is scheduled (and
 * each driver counts metrics.eventsScheduled once the lifecycle is actually scheduled).
 */
export async function prepareRecipient(job: SendJob, delays?: { minMs: number; maxMs: number }): Promise<SimEvent[]> {
  await sleep(between(5, 25)); // simulated channel-accept latency
  const timeline = buildTimeline(job.communicationId, job.channel, delays);

  log.info("message sent → lifecycle scheduled", {
    communicationId: job.communicationId,
    channel: job.channel,
    events: timeline.map((e) => e.type).join(">"),
  });
  return timeline;
}

/**
 * In-memory driver's per-recipient task: each event becomes an independent timer that POSTs a
 * receipt back to the CRM (lost on restart — the reason the pg driver exists).
 */
export async function processRecipient(job: SendJob): Promise<void> {
  const timeline = await prepareRecipient(job);
  metrics.eventsScheduled += timeline.length;
  for (const ev of timeline) {
    setTimeout(() => {
      void deliverReceipt(job.communicationId, job.channel, ev);
    }, ev.delayMs);
  }
}

/**
 * Process-wide bound on in-flight tasks for the pg driver: every send-batch handler runs its
 * recipients through ONE limiter, so peak recipient concurrency stays <= the limit however many
 * batches pg-boss hands this process at once (the guarantee DeliveryWorker gives in memory). A
 * finishing task hands its slot straight to the next waiter, so a newcomer can never squeeze past.
 */
export function createLimiter(concurrency: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async function limit<T>(task: () => Promise<T>): Promise<T> {
    if (active < concurrency) active++;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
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

/** What the HTTP layer needs from a queue backend — `memory` (DeliveryWorker) or `pg` (pg-boss). */
export interface QueueDriver {
  readonly kind: "memory" | "pg";
  /**
   * Accept batches (one queue job each). Resolves once they are queued — durably, for pg. Idempotent
   * per communication: a communicationId that already has a lifecycle (a retried or replayed send)
   * gets no second one.
   */
  enqueue(batches: BatchJob[]): Promise<void>;
  /** Recipients/batches accepted but not yet started, plus per-queue sizes where the backend has them. */
  stats(): Promise<QueueStats>;
  deadLetters(): Promise<{ count: number; items: DeadLetter[] }>;
  /** Put every dead-lettered receipt back on the delivery path (e.g. after fixing a secret mismatch). */
  replayDeadLetters(): Promise<{ replayed: number }>;
  /** Readiness: backend reachable and workers running. */
  ready(): Promise<boolean>;
  /** Graceful stop: in-flight work finishes first. */
  stop(): Promise<void>;
}

export type QueueStats = {
  queued: number; // recipients accepted, not yet started
  queuedBatches: number;
  deadLetterSize: number;
  queues?: Record<string, { queued: number; active: number }>;
};

/** How many accepted communicationIds the memory driver remembers for dedupe (oldest forgotten first). */
const MEMORY_DEDUPE_LIMIT = 100_000;

/** The original in-process queue: fast and dependency-free, but a restart loses queued work and timers. */
export class MemoryQueueDriver implements QueueDriver {
  readonly kind = "memory" as const;
  private queue = new Queue<BatchJob>();
  private worker: DeliveryWorker;
  // communicationIds already given a lifecycle (insertion-ordered, so the oldest is evicted first).
  // Per process, like everything else in this driver.
  private seen = new Set<string>();

  constructor(concurrency: number, run?: (job: SendJob) => Promise<void>) {
    this.worker = new DeliveryWorker(this.queue, concurrency, run);
  }

  async enqueue(batches: BatchJob[]): Promise<void> {
    for (const batch of batches) {
      const sends = batch.sends.filter((s) => {
        if (this.seen.has(s.communicationId)) return false;
        this.seen.add(s.communicationId);
        if (this.seen.size > MEMORY_DEDUPE_LIMIT) this.seen.delete(this.seen.values().next().value!);
        return true;
      });
      metrics.duplicateSendsSkipped += batch.sends.length - sends.length;
      if (sends.length > 0) this.queue.enqueue({ ...batch, sends });
    }
    this.worker.notify();
  }

  async stats(): Promise<QueueStats> {
    return { queued: this.worker.pendingRecipients(), queuedBatches: this.queue.size, deadLetterSize: deadLetter.length };
  }

  async deadLetters() {
    return { count: deadLetter.length, items: deadLetter };
  }

  async replayDeadLetters() {
    const items = deadLetter.splice(0);
    // same path as a first delivery: retried with backoff, dead-lettered again if it still fails
    for (const d of items) void deliverReceipt(d.communicationId, d.channel, d.event);
    return { replayed: items.length };
  }

  async ready() {
    return true;
  }

  async stop() {
    const dropped = this.worker.pendingRecipients();
    if (dropped > 0) log.warn("memory queue stopped with work still queued — it is lost", { recipients: dropped });
  }
}
