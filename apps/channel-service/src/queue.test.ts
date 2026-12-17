import { describe, it, expect, vi } from "vitest";
import { Queue, DeliveryWorker, MemoryQueueDriver, createLimiter, type BatchJob, type SendJob } from "./queue";
import { deadLetter, metrics } from "./state";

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

/**
 * The pg driver runs every send-batch handler's recipients through ONE shared limiter, so the same
 * gate must hold when several batches are in hand at once: peak in-flight <= limit, each task once.
 */
describe("createLimiter: shared recipient bound for concurrent batches (pg driver)", () => {
  it("keeps peak concurrency <= limit across concurrent callers and runs every task exactly once", async () => {
    const LIMIT = 8;
    const limit = createLimiter(LIMIT);
    let live = 0;
    let peak = 0;
    const seen: string[] = [];
    const task = (id: string) => async () => {
      live++;
      peak = Math.max(peak, live);
      await tick();
      seen.push(id);
      live--;
      return id;
    };
    // 5 "batches" of 40 recipients each, all handed in at once
    const batches = chunk(makeSends(200), 40);
    const results = await Promise.all(batches.map((b) => Promise.all(b.map((s) => limit(task(s.communicationId))))));

    expect(peak).toBeLessThanOrEqual(LIMIT);
    expect(peak).toBe(LIMIT); // and it actually uses the headroom
    expect(results.flat()).toEqual(makeSends(200).map((s) => s.communicationId));
    expect(new Set(seen).size).toBe(200);
  });

  it("releases the slot when a task throws", async () => {
    const limit = createLimiter(1);
    await expect(limit(async () => { throw new Error("boom"); })).rejects.toThrow("boom");
    await expect(limit(async () => "ok")).resolves.toBe("ok");
  });
});

/**
 * The CRM may retry /send/batch after a timeout even though the first attempt was accepted, so the
 * driver must be idempotent per communication: a repeated communicationId gets no second lifecycle.
 */
describe("MemoryQueueDriver: idempotent per communication", () => {
  it("runs each communication once even when the same sends are enqueued again (a CRM retry)", async () => {
    const seen: string[] = [];
    const driver = new MemoryQueueDriver(8, async (job) => {
      seen.push(job.communicationId);
    });
    const skippedBefore = metrics.duplicateSendsSkipped;
    const sends = makeSends(25);

    await driver.enqueue(chunk(sends, 10).map((group) => ({ batchId: "first", sends: group })));
    await driver.enqueue(chunk(sends, 7).map((group) => ({ batchId: "retry", sends: group }))); // same comms, other chunking
    await driver.enqueue([{ batchId: "dup-in-one", sends: [sends[0], sends[0]] }]);

    let guard = 0;
    while ((await driver.stats()).queued > 0 && guard++ < 100_000) await tick();
    await tick();

    expect(seen.sort()).toEqual(sends.map((s) => s.communicationId).sort());
    expect(metrics.duplicateSendsSkipped - skippedBefore).toBe(27);
  });

  it("replays dead letters through the normal delivery path and empties the queue", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 } as Response);
    vi.stubGlobal("fetch", fetchMock);
    try {
      deadLetter.length = 0;
      const event = { providerEventId: "evt-dlq", type: "SENT" as const, occurredAt: new Date().toISOString(), final: false, delayMs: 0 };
      deadLetter.push({ communicationId: "c-dlq", channel: "SMS", event, attempts: 5, lastError: "HTTP 401", failedAt: new Date().toISOString() });

      const driver = new MemoryQueueDriver(1);
      expect(await driver.replayDeadLetters()).toEqual({ replayed: 1 });
      expect(deadLetter.length).toBe(0);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string)).toMatchObject({ communicationId: "c-dlq", providerEventId: "evt-dlq" });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
