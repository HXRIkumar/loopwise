/**
 * One config object holds the CHANNEL-DIFFERENTIATED outcome probabilities. Because the four
 * channels really do behave differently here, "WhatsApp beat SMS for dormant high-LTV" becomes
 * true in the data — so the CRM's channel analytics and the agent's learning loop have genuine
 * signal, not noise. These are illustrative assumptions (documented in the README), tune freely.
 *
 * Runtime settings come from env, parsed ONCE at startup with zod: a typo'd number or a pg driver
 * without DATABASE_URL fails the boot with a readable message instead of surfacing later as NaN
 * concurrency or a queue that never starts.
 */
import { z } from "zod";

export type Channel = "WHATSAPP" | "SMS" | "EMAIL" | "RCS";

export type LifecycleStatus =
  | "QUEUED"
  | "SENT"
  | "DELIVERED"
  | "OPENED"
  | "READ"
  | "CLICKED"
  | "CONVERTED"
  | "FAILED";

export type ChannelProfile = {
  delivered: number; // P(delivered | sent)
  opened: number; // P(opened | delivered)
  readOfOpened: number; // P(read | opened)
  clickedOfRead: number; // P(clicked | read)
  convertedOfClicked: number; // P(converted | clicked)
};

export const CHANNEL_PROFILES: Record<Channel, ChannelProfile> = {
  WHATSAPP: { delivered: 0.92, opened: 0.8, readOfOpened: 0.7, clickedOfRead: 0.3, convertedOfClicked: 0.12 },
  SMS: { delivered: 0.97, opened: 0.55, readOfOpened: 0.6, clickedOfRead: 0.12, convertedOfClicked: 0.1 },
  EMAIL: { delivered: 0.88, opened: 0.4, readOfOpened: 0.65, clickedOfRead: 0.18, convertedOfClicked: 0.11 },
  RCS: { delivered: 0.9, opened: 0.7, readOfOpened: 0.68, clickedOfRead: 0.25, convertedOfClicked: 0.12 },
};

export const CHANNELS: Channel[] = ["WHATSAPP", "SMS", "EMAIL", "RCS"];

// exponential backoff schedule for the in-memory receipt callback (4 retries). The pg driver uses
// pg-boss's own retries instead (RECEIPT_RETRY_*).
export const RETRY_BACKOFFS_MS = [500, 1000, 2000, 4000];

const positiveInt = (fallback: number) => z.coerce.number().int().positive().default(fallback);
const nonNegativeInt = (fallback: number) => z.coerce.number().int().min(0).default(fallback);

const EnvSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    CRM_RECEIPTS_URL: z.url({ protocol: /^https?$/ }).default("http://localhost:3000/api/receipts"),
    // generous per-receipt timeout: a high-latency pooled DB (e.g. Supabase over a hotspot) can take
    // seconds per receipt; aborting at 5s caused needless retries → dead-letters. 12s lets it land.
    REQUEST_TIMEOUT_MS: positiveInt(12000),
    WORKER_CONCURRENCY: positiveInt(8),
    // cap concurrent in-flight receipt callbacks so a burst can't exhaust the CRM's DB connection
    // pool. At scale this is the rate-limit/backpressure you'd put on a webhook fan-out.
    RECEIPT_CONCURRENCY: positiveInt(10),
    // Queue granularity: incoming sends are chunked into batches of this many recipients (one
    // BatchJob each). This controls ONLY the queue unit size — the worker still bounds EFFECTIVE
    // recipient concurrency to WORKER_CONCURRENCY, so batchSize never widens how many recipients run
    // at once. (BATCH_SIZE=1 reproduces the original one-send-per-job.)
    BATCH_SIZE: positiveInt(10),
    // each lifecycle event is POSTed back after a random delay in this band → events arrive
    // OUT OF ORDER, exercising the CRM's reducer. Tests shrink it to stay fast.
    EVENT_DELAY_MIN_MS: nonNegativeInt(2000),
    EVENT_DELAY_MAX_MS: nonNegativeInt(10000),
    DATABASE_URL: z.string().optional(),
    // memory = DB-less dev/tests (a restart loses queued work); pg = durable pg-boss queue.
    QUEUE_DRIVER: z.enum(["memory", "pg"]).optional(),
    // pg driver only: pg-boss retries per receipt before it lands in the receipt-dlq queue.
    RECEIPT_RETRY_LIMIT: nonNegativeInt(5),
    RECEIPT_RETRY_DELAY_SECONDS: nonNegativeInt(1),
    RECEIPT_RETRY_BACKOFF: z.stringbool().default(true),
    QUEUE_POLL_INTERVAL_SECONDS: z.coerce.number().min(0.5).default(2),
    // shared with the CRM; unset = dev mode (unsigned requests accepted, outgoing unsigned) — allowed
    // only outside production: a production boot without it fails (see superRefine), never opens up.
    WEBHOOK_SIGNING_SECRET: z.string().optional(),
    NODE_ENV: z.string().optional(),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    LOG_PRETTY: z.stringbool().default(false),
  })
  .superRefine((env, ctx) => {
    if (env.EVENT_DELAY_MIN_MS > env.EVENT_DELAY_MAX_MS) {
      ctx.addIssue({ code: "custom", path: ["EVENT_DELAY_MIN_MS"], message: "must be <= EVENT_DELAY_MAX_MS" });
    }
    if (env.QUEUE_DRIVER === "pg" && !env.DATABASE_URL) {
      ctx.addIssue({ code: "custom", path: ["DATABASE_URL"], message: "is required when QUEUE_DRIVER=pg" });
    }
    if (env.NODE_ENV === "production" && !env.WEBHOOK_SIGNING_SECRET) {
      ctx.addIssue({ code: "custom", path: ["WEBHOOK_SIGNING_SECRET"], message: "is required when NODE_ENV=production" });
    }
  })
  .transform((env) => ({
    port: env.PORT,
    crmReceiptsUrl: env.CRM_RECEIPTS_URL,
    requestTimeoutMs: env.REQUEST_TIMEOUT_MS,
    workerConcurrency: env.WORKER_CONCURRENCY,
    receiptConcurrency: env.RECEIPT_CONCURRENCY,
    batchSize: env.BATCH_SIZE,
    eventDelayMinMs: env.EVENT_DELAY_MIN_MS,
    eventDelayMaxMs: env.EVENT_DELAY_MAX_MS,
    queueDriver: env.QUEUE_DRIVER ?? (env.DATABASE_URL ? "pg" : "memory"),
    databaseUrl: env.DATABASE_URL,
    receiptRetryLimit: env.RECEIPT_RETRY_LIMIT,
    receiptRetryDelaySeconds: env.RECEIPT_RETRY_DELAY_SECONDS,
    receiptRetryBackoff: env.RECEIPT_RETRY_BACKOFF,
    queuePollIntervalSeconds: env.QUEUE_POLL_INTERVAL_SECONDS,
    webhookSigningSecret: env.WEBHOOK_SIGNING_SECRET,
    logLevel: env.LOG_LEVEL,
    logPretty: env.LOG_PRETTY,
  }));

export type Config = z.output<typeof EnvSchema>;

export class ConfigError extends Error {}

/** Parse + validate env. Empty strings count as unset (a blank `FOO=` line in .env). */
export function parseConfig(env: Record<string, string | undefined>): Config {
  const set = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== ""));
  const parsed = EnvSchema.safeParse(set);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join(".") || "env"}: ${i.message}`);
    throw new ConfigError(`Invalid channel-service configuration:\n${lines.join("\n")}`);
  }
  return parsed.data;
}

function loadConfig(): Config {
  try {
    return parseConfig(process.env);
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    // eslint-disable-next-line no-console
    console.error(e.message);
    process.exit(1);
  }
}

export const CONFIG: Config = loadConfig();

/** Derive the CRM origin from the receipts URL so /stress can provision real communications. */
export function crmProvisionUrl(receiptsUrl: string = CONFIG.crmReceiptsUrl): string {
  return `${new URL(receiptsUrl).origin}/api/stress`;
}
