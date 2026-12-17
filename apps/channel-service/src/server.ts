/**
 * Channel service — the delivery pipeline, deliberately its OWN process. A serverless function can't
 * hold a long-running worker or the lifecycle schedule this needs, so delivery lives here while the
 * CRM stays stateless. This entry picks the queue backend (QUEUE_DRIVER: pg-boss on Postgres when
 * DATABASE_URL is set, else in-memory), serves the HTTP surface from app.ts, and shuts down
 * gracefully on SIGTERM/SIGINT: refuse new work, let in-flight jobs finish, then close the server.
 */
import "./env"; // .env.local before .env, like the CRM
import type { Server } from "http";
import { CONFIG } from "./config";
import { createApp } from "./app";
import { MemoryQueueDriver, type QueueDriver } from "./queue";
import { PgQueueDriver } from "./pg-queue";
import { log, logger } from "./logger";

const SHUTDOWN_GRACE_MS = 30_000;

async function main() {
  const driver: QueueDriver =
    CONFIG.queueDriver === "pg" ? await PgQueueDriver.start(CONFIG) : new MemoryQueueDriver(CONFIG.workerConcurrency);
  const lifecycle = { draining: false };
  const server = createApp({ config: CONFIG, driver, lifecycle }).listen(CONFIG.port, () => {
    log.info(`channel-service listening on :${CONFIG.port}`, {
      crmReceiptsUrl: CONFIG.crmReceiptsUrl,
      concurrency: CONFIG.workerConcurrency,
      queueDriver: driver.kind,
    });
  });

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info("shutting down", { signal });
    lifecycle.draining = true; // POSTs → 503, /ready → 503
    const closed = closeServer(server);
    try {
      await driver.stop(); // pg: workers stop fetching, in-flight jobs finish
      await closed;
      log.info("shutdown complete");
      logger.flush();
      process.exit(0);
    } catch (e) {
      log.error("shutdown failed", { error: e instanceof Error ? e.message : String(e) });
      logger.flush();
      process.exit(1);
    }
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

/** Stop accepting connections and wait for in-flight requests; force-close stragglers after the grace period. */
function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    const force = setTimeout(() => server.closeAllConnections(), SHUTDOWN_GRACE_MS);
    server.close(() => {
      clearTimeout(force);
      resolve();
    });
    server.closeIdleConnections();
  });
}

main().catch((e) => {
  log.error("channel-service failed to start", { error: e instanceof Error ? e.message : String(e) });
  logger.flush();
  process.exit(1);
});
