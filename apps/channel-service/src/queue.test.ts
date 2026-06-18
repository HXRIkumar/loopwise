import { describe, it, expect } from "vitest";
import { Queue, DeliveryWorker, type BatchJob, type SendJob } from "./queue";

// Yield one macrotask — long enough for a recipient to "hold" its slot so concurrency is observable.
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

function makeSends(n: number): SendJob[] {
  return Array.from({ length: n }, (_, i) => ({
    communicationId: `c${i}`,
    recipient: `r${i}`,
    message: "m",
    channel: "EMAIL" as const,
  }));
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * THE MUST-PASS GATE: effective recipient concurrency must stay <= WORKER_CONCURRENCY regardless of
 * BATCH_SIZE. We inject a counting `run` into the worker (so no real timers/network), enqueue 200
 * recipients chunked at the BATCH_SIZE under test, drain, and assert peak in-flight <= 8 and that
 * every recipient ran exactly once. BATCH_SIZE=1 reproduces the original one-send-per-job behavior;
 * 10/100/1000 prove a larger batch never widens concurrency.
 */
describe("DeliveryWorker: peak recipient concurrency <= WORKER_CONCURRENCY, regardless of BATCH_SIZE", () => {
  const WORKER_CONCURRENCY = 8;
  const TOTAL = 200;

  for (const batchSize of [1, 10, 100, 1000]) {
    it(`peak concurrent recipients <= ${WORKER_CONCURRENCY} at BATCH_SIZE=${batchSize}`, async () => {
      const queue = new Queue<BatchJob>();
      let live = 0;
      let peak = 0;
      let processed = 0;
      const run = async (_job: SendJob): Promise<void> => {
        live++;
        peak = Math.max(peak, live);
        await tick(); // hold the slot
        processed++;
        live--;
      };
      const worker = new DeliveryWorker(queue, WORKER_CONCURRENCY, run);

      // chunk 200 recipients at the BATCH_SIZE under test → BatchJobs
      for (const group of chunk(makeSends(TOTAL), batchSize)) {
        queue.enqueue({ batchId: "test-batch", sends: group });
      }
      worker.notify();

      // drain (guarded so a stuck worker fails the assertion instead of hanging)
      let guard = 0;
      while (processed < TOTAL && guard++ < 100_000) await tick();

      expect(peak).toBeLessThanOrEqual(WORKER_CONCURRENCY); // ← the gate
      expect(processed).toBe(TOTAL); // every recipient ran exactly once
    });
  }
});

/**
 * INVARIANTS: batching changes only the queue unit, never how much work exists.
 *
 * Count parity: each recipient flows through `run` (= processRecipient) EXACTLY ONCE for any
 * BATCH_SIZE — no drops, no duplicates, no extras. Since processRecipient is the verbatim old
 * per-job body (Phase 2) and simulator.ts is untouched (still one timeline with exactly one `final`
 * per recipient — see simulator.test.ts), this guarantees the SAME number of Communication and
 * CommunicationEvent rows as before, and that settledAt / campaign COMPLETED (CRM-side, driven by the
 * one `final` per recipient) fire at the same logical point.
 *
 * No batchId leak: batchId lives ONLY on BatchJob. The object handed to the per-recipient task (a
 * SendJob) carries no batchId, so it cannot reach deliverReceipt / the receipt payload.
 */
describe("DeliveryWorker invariants: count parity + no batchId leak", () => {
  const WORKER_CONCURRENCY = 8;
  const TOTAL = 200;

  it("runs each recipient exactly once (same comm/event count as before), for any BATCH_SIZE", async () => {
    for (const batchSize of [1, 10, 100, 1000]) {
      const queue = new Queue<BatchJob>();
      const seen: string[] = [];
      const run = async (job: SendJob): Promise<void> => {
        seen.push(job.communicationId);
        await tick();
      };
      const worker = new DeliveryWorker(queue, WORKER_CONCURRENCY, run);

      const sends = makeSends(TOTAL);
      for (const group of chunk(sends, batchSize)) queue.enqueue({ batchId: "b", sends: group });
      worker.notify();

      let guard = 0;
      while (seen.length < TOTAL && guard++ < 100_000) await tick();

      expect(seen.length).toBe(TOTAL); // no drops, no extras
      expect(new Set(seen).size).toBe(TOTAL); // no duplicates
      expect([...seen].sort()).toEqual(sends.map((s) => s.communicationId).sort()); // exactly the input set
    }
  });

  it("batchId never reaches the per-recipient task, so it can't reach the receipt payload", async () => {
    const queue = new Queue<BatchJob>();
    const jobs: SendJob[] = [];
    const run = async (job: SendJob): Promise<void> => {
      jobs.push(job);
      await tick();
    };
    const worker = new DeliveryWorker(queue, WORKER_CONCURRENCY, run);

    queue.enqueue({ batchId: "SECRET-INTERNAL-BATCH-ID", sends: makeSends(5) });
    worker.notify();

    let guard = 0;
    while (jobs.length < 5 && guard++ < 100_000) await tick();

    expect(jobs.length).toBe(5);
    for (const job of jobs) {
      expect(job).not.toHaveProperty("batchId");
      // a SendJob is exactly these four fields — nothing else (no batch context) flows downstream
      expect(Object.keys(job).sort()).toEqual(["channel", "communicationId", "message", "recipient"]);
    }
  });
});
