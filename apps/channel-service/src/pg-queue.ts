/**
 * Durable queue driver — pg-boss on Postgres (SKIP LOCKED), in its own `pgboss` schema of DATABASE_URL.
 * It replaces the in-memory pieces a restart used to lose:
 *   send-batch   one job per accepted batch. Its recipients run through one process-wide limiter (peak
 *                recipient concurrency <= WORKER_CONCURRENCY) and the batch's receipt jobs are inserted
 *                in the SAME transaction that completes it: a crash mid-batch rolls back and re-runs the
 *                batch, so a recipient's lifecycle is never duplicated or dropped. A communication that
 *                already has a lifecycle (the CRM retried or replayed /send/batch) is skipped — see
 *                scheduleLifecycles.
 *   receipt      one job per lifecycle event, deferred by the event's delay (startAfter replaces
 *                setTimeout). pg-boss owns retries with backoff and moves exhausted jobs to receipt-dlq;
 *                a permanent CRM rejection (4xx other than 401/403/408/429) is dead-lettered without
 *                retrying. The job id is derived from providerEventId (itself hash(communicationId,
 *                stage)), so the same event is never enqueued twice.
 *   receipt-dlq  dead letters, read back by GET /dead-letter and re-queued by POST /dead-letter/replay.
 */
import { PgBoss, type Db, type Job, type JobResult, type JobWithMetadata, type Queue as QueueOptions } from "pg-boss";
import type { Channel, Config } from "./config";
import { stableUuid, type SimEvent } from "./simulator";
import { attemptReceipt } from "./receipts-client";
import { createLimiter, prepareRecipient, type BatchJob, type QueueDriver, type QueueStats, type SendJob } from "./queue";
import { metrics, countStatus, type DeadLetter } from "./state";
import { log } from "./logger";

export const PGBOSS_SCHEMA = "pgboss";
export const QUEUES = { sendBatch: "send-batch", receipt: "receipt", receiptDlq: "receipt-dlq" } as const;

export type ReceiptJob = { communicationId: string; channel: Channel; event: SimEvent };

/** One recipient's planned lifecycle, before it is turned into receipt jobs. */
export type Lifecycle = { send: SendJob; timeline: SimEvent[] };

/**
 * pg-boss job ids are uuids. Deriving the receipt job's id from providerEventId makes a second enqueue
 * of the same event collide on the primary key and be dropped (pg-boss inserts ON CONFLICT DO NOTHING)
 * for as long as the job row is retained — unlike a singletonKey, which on a standard queue only
 * dedupes inside a throttle window.
 */
export function receiptJobId(providerEventId: string): string {
  return stableUuid(providerEventId);
}

const receiptJob = (to: Pick<SendJob, "communicationId" | "channel">, event: SimEvent) => ({
  id: receiptJobId(event.providerEventId),
  startAfter: event.delayMs / 1000,
  data: { communicationId: to.communicationId, channel: to.channel, event } satisfies ReceiptJob,
});

// Live counts straight from pg-boss's job table (its cached queue stats refresh only about once a
// minute). "queued" includes deferred jobs: a receipt waiting out its delay is not delivered yet.
const COUNTS_SQL = `
  SELECT name,
    count(*) FILTER (WHERE state IN ('created', 'retry'))::int AS queued,
    count(*) FILTER (WHERE state = 'active')::int AS active,
    COALESCE(sum(jsonb_array_length(data->'sends')) FILTER (WHERE state IN ('created', 'retry')), 0)::int AS recipients
  FROM ${PGBOSS_SCHEMA}.job
  WHERE name = ANY($1::text[]) AND state IN ('created', 'retry', 'active')
  GROUP BY name`;

export class PgQueueDriver implements QueueDriver {
  readonly kind = "pg" as const;
  private running = false;

  private constructor(
    private readonly boss: PgBoss,
    private readonly cfg: Config
  ) {}

  /** Connect, install/migrate the pgboss schema, create the queues and (unless work=false) start the workers. */
  static async start(cfg: Config, opts: { work?: boolean } = {}): Promise<PgQueueDriver> {
    const boss = new PgBoss({
      connectionString: cfg.databaseUrl,
      schema: PGBOSS_SCHEMA,
      application_name: "loopwise-channel-service",
      schedule: false, // no cron jobs here
    });
    // an 'error' event with no listener would crash the process
    boss.on("error", (err) => log.error("pg-boss error", { error: err.message }));
    boss.on("warning", (w) => log.warn("pg-boss warning", { warning: w.message }));
    await boss.start();

    const driver = new PgQueueDriver(boss, cfg);
    await driver.createQueues();
    if (opts.work !== false) await driver.startWorkers();
    driver.running = true;
    return driver;
  }

  private async createQueues() {
    const sendBatch: Omit<QueueOptions, "name"> = { retryLimit: 5, retryDelay: 1, retryBackoff: true, expireInSeconds: 120 };
    const receipt: Omit<QueueOptions, "name"> = {
      retryLimit: this.cfg.receiptRetryLimit,
      retryDelay: this.cfg.receiptRetryDelaySeconds,
      retryBackoff: this.cfg.receiptRetryBackoff,
      expireInSeconds: Math.ceil(this.cfg.requestTimeoutMs / 1000) + 30,
      deadLetter: QUEUES.receiptDlq,
    };
    await this.boss.createQueue(QUEUES.receiptDlq);
    for (const [name, options] of [[QUEUES.sendBatch, sendBatch], [QUEUES.receipt, receipt]] as const) {
      await this.boss.createQueue(name, options);
      // createQueue is a no-op for an existing queue; re-apply so an env change (e.g. RECEIPT_RETRY_LIMIT) lands
      await this.boss.updateQueue(name, options);
    }
  }

  private async startWorkers() {
    const { cfg, boss } = this;
    const limit = createLimiter(cfg.workerConcurrency);
    const delays = { minMs: cfg.eventDelayMinMs, maxMs: cfg.eventDelayMaxMs };
    // keep fetching while there is work; poll at the interval once a fetch comes back empty
    const polling = { batchSize: 1, burstWhenBatchFull: true, pollingIntervalSeconds: cfg.queuePollIntervalSeconds };

    // two batches in hand so the shared recipient pool doesn't idle between batches
    await boss.work(
      QUEUES.sendBatch,
      { ...polling, localConcurrency: 2, transactional: true },
      async ([job]: Job<BatchJob>[], tx: Db) => {
        const lifecycles = await Promise.all(
          job.data.sends.map((send) => limit(async () => ({ send, timeline: await prepareRecipient(send, delays) })))
        );
        await this.scheduleLifecycles(lifecycles, tx);
      }
    );

    await boss.work(
      QUEUES.receipt,
      { ...polling, localConcurrency: cfg.receiptConcurrency, includeMetadata: true, perJobResults: true },
      async ([job]: JobWithMetadata<ReceiptJob>[]) => [await this.deliver(job)]
    );
  }

  /** One receipt attempt; pg-boss turns the result into complete / retry / dead-letter. */
  private async deliver(job: JobWithMetadata<ReceiptJob>): Promise<JobResult> {
    const { communicationId, event } = job.data;
    const result = await attemptReceipt(this.cfg, communicationId, event);
    if (result.outcome === "ok") {
      metrics.eventsDeliveredOk++;
      countStatus(event.type);
      return { id: job.id, status: "completed" };
    }

    const output = { error: result.error };
    const ctx = { communicationId, type: event.type, providerEventId: event.providerEventId, attempt: job.retryCount + 1, error: result.error };
    if (result.outcome === "permanent") {
      metrics.eventsDeadLettered++;
      log.error("receipt rejected (permanent) → dead-lettered", ctx);
      return { id: job.id, status: "deadletter", output };
    }
    if (job.retryCount >= job.retryLimit) {
      metrics.eventsDeadLettered++;
      log.error("receipt dead-lettered after retries", ctx);
    } else {
      metrics.eventsRetried++;
      log.warn("receipt failed, retrying", ctx);
    }
    return { id: job.id, status: "failed", output };
  }

  async enqueue(batches: BatchJob[]): Promise<void> {
    await this.boss.insert(QUEUES.sendBatch, batches.map((batch) => ({ id: batch.batchId, data: batch })));
  }

  /** Each lifecycle event becomes its own job, due after the event's delay. `db` joins a caller's transaction. */
  async enqueueReceipts(receipts: ReceiptJob[], db?: Db): Promise<void> {
    if (receipts.length === 0) return;
    const jobs = receipts.map((r) => receiptJob(r, r.event));
    await this.boss.insert(QUEUES.receipt, jobs, db ? { db } : {});
  }

  /**
   * Turn planned lifecycles into receipt jobs — at most ONE lifecycle per communication, ever.
   * Every timeline opens with SENT, and that event's id (so its job id) is derived from the
   * communicationId alone. Inserting the opening jobs first is therefore the per-communication claim:
   * pg-boss inserts ON CONFLICT DO NOTHING and returns only the ids it inserted, so a communication
   * whose opening job already exists (a retried or replayed /send/batch) is skipped whole and two
   * different random timelines can never interleave. A concurrent duplicate waits on the first
   * insert's row lock, then conflicts (two overlapping batches claiming in opposite order can
   * deadlock; Postgres aborts one, pg-boss retries that batch, and the retry skips). Run inside the
   * batch's transaction, so a crash rolls the claim back with everything else. Relies on pg-boss
   * retaining the completed opening job (deleteAfterSeconds, 7 days by default); past that, a
   * duplicate still collapses per stage at the CRM's UNIQUE providerEventId.
   */
  async scheduleLifecycles(lifecycles: Lifecycle[], db?: Db): Promise<void> {
    // one per communication even if a request listed it twice (pg-boss rejects duplicate ids in one insert)
    const byOpening = new Map(lifecycles.map((l) => [receiptJobId(l.timeline[0].providerEventId), l]));
    if (byOpening.size === 0) return;
    const opening = [...byOpening.values()].map((l) => receiptJob(l.send, l.timeline[0]));
    const claimed = (await this.boss.insert(QUEUES.receipt, opening, { returnId: true, ...(db ? { db } : {}) })) ?? [];
    const fresh = claimed.map((id) => byOpening.get(id)!);
    const rest = fresh.flatMap((l) => l.timeline.slice(1).map((event) => receiptJob(l.send, event)));
    if (rest.length > 0) await this.boss.insert(QUEUES.receipt, rest, db ? { db } : {});

    metrics.eventsScheduled += fresh.reduce((n, l) => n + l.timeline.length, 0);
    const skipped = lifecycles.length - fresh.length;
    if (skipped > 0) {
      metrics.duplicateSendsSkipped += skipped;
      log.info("duplicate sends skipped: lifecycle already scheduled", { skipped });
    }
  }

  async stats(): Promise<QueueStats> {
    const { rows } = await this.boss.getDb().executeSql(COUNTS_SQL, [Object.values(QUEUES)]);
    const queues: NonNullable<QueueStats["queues"]> = {};
    for (const name of Object.values(QUEUES)) queues[name] = { queued: 0, active: 0 };
    let recipients = 0;
    for (const row of rows) {
      queues[row.name] = { queued: row.queued, active: row.active };
      if (row.name === QUEUES.sendBatch) recipients = row.recipients;
    }
    return {
      queued: recipients,
      queuedBatches: queues[QUEUES.sendBatch].queued,
      deadLetterSize: queues[QUEUES.receiptDlq].queued,
      queues,
    };
  }

  async deadLetters(): Promise<{ count: number; items: DeadLetter[] }> {
    const [jobs, stats] = await Promise.all([
      this.boss.findJobs<ReceiptJob>(QUEUES.receiptDlq, { queued: true, limit: 500 }),
      this.stats(),
    ]);
    const items = jobs.map((job) => ({
      communicationId: job.data.communicationId,
      channel: job.data.channel,
      event: job.data.event,
      attempts: (job.sourceRetryCount ?? 0) + 1,
      lastError: String((job.sourceOutput as { error?: string } | null)?.error ?? "unknown"),
      failedAt: job.createdOn.toISOString(),
    }));
    return { count: stats.deadLetterSize, items };
  }

  /**
   * Move every dead letter back onto the receipt queue, due now, with the queue's full retry budget.
   * pg-boss's redrive is one statement per page (insert into the source queue + delete from the DLQ,
   * SKIP LOCKED), so concurrent replays can't move the same dead letter twice; a delivered duplicate
   * would be a no-op at the CRM anyway (UNIQUE providerEventId).
   */
  async replayDeadLetters(): Promise<{ replayed: number }> {
    const page = 1000;
    let replayed = 0;
    for (;;) {
      const moved = await this.boss.redrive(QUEUES.receiptDlq, { limit: page });
      replayed += moved;
      if (moved < page) break;
    }
    if (replayed > 0) log.info("dead letters replayed", { replayed });
    return { replayed };
  }

  async ready(): Promise<boolean> {
    if (!this.running) return false;
    try {
      await this.boss.getDb().executeSql("SELECT 1");
      return true;
    } catch {
      return false;
    }
  }

  /** Graceful: workers stop fetching and in-flight jobs finish (up to 30 s) before the pool closes. */
  async stop(): Promise<void> {
    this.running = false;
    await this.boss.stop({ graceful: true, timeout: 30_000 });
  }
}
