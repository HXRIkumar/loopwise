import { describe, it, expect } from "vitest";
import { parseConfig, ConfigError, crmProvisionUrl } from "./config";

describe("parseConfig", () => {
  it("applies defaults and picks the memory driver when there is no DATABASE_URL", () => {
    const cfg = parseConfig({});
    expect(cfg).toMatchObject({
      port: 4000,
      crmReceiptsUrl: "http://localhost:3000/api/receipts",
      workerConcurrency: 8,
      receiptConcurrency: 10,
      batchSize: 10,
      eventDelayMinMs: 2000,
      eventDelayMaxMs: 10000,
      queueDriver: "memory",
      receiptRetryLimit: 5,
      receiptRetryBackoff: true,
      logPretty: false,
    });
    expect(cfg.webhookSigningSecret).toBeUndefined();
  });

  it("defaults to the pg driver when DATABASE_URL is set, unless QUEUE_DRIVER overrides it", () => {
    expect(parseConfig({ DATABASE_URL: "postgres://x/y" }).queueDriver).toBe("pg");
    expect(parseConfig({ DATABASE_URL: "postgres://x/y", QUEUE_DRIVER: "memory" }).queueDriver).toBe("memory");
  });

  it("coerces numbers and booleans from strings, and treats empty strings as unset", () => {
    const cfg = parseConfig({ PORT: "4100", WORKER_CONCURRENCY: "3", LOG_PRETTY: "true", WEBHOOK_SIGNING_SECRET: "" });
    expect(cfg.port).toBe(4100);
    expect(cfg.workerConcurrency).toBe(3);
    expect(cfg.logPretty).toBe(true);
    expect(cfg.webhookSigningSecret).toBeUndefined();
  });

  it("fails fast with one readable line per bad variable", () => {
    let err: unknown;
    try {
      parseConfig({ WORKER_CONCURRENCY: "0", BATCH_SIZE: "ten", CRM_RECEIPTS_URL: "not a url" });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ConfigError);
    const msg = (err as Error).message;
    for (const key of ["WORKER_CONCURRENCY", "BATCH_SIZE", "CRM_RECEIPTS_URL"]) {
      expect(msg).toContain(`- ${key}:`);
    }
  });

  it("checks cross-field rules: pg needs DATABASE_URL, delay band must be ordered", () => {
    expect(() => parseConfig({ QUEUE_DRIVER: "pg" })).toThrow(/- DATABASE_URL: is required when QUEUE_DRIVER=pg/);
    expect(() => parseConfig({ EVENT_DELAY_MIN_MS: "500", EVENT_DELAY_MAX_MS: "100" })).toThrow(/- EVENT_DELAY_MIN_MS:/);
  });

  it("fails closed in production: no WEBHOOK_SIGNING_SECRET → the boot fails instead of accepting unsigned requests", () => {
    expect(() => parseConfig({ NODE_ENV: "production" })).toThrow(/- WEBHOOK_SIGNING_SECRET: is required when NODE_ENV=production/);
    expect(() => parseConfig({ NODE_ENV: "production", WEBHOOK_SIGNING_SECRET: "" })).toThrow(/WEBHOOK_SIGNING_SECRET/);
    expect(parseConfig({ NODE_ENV: "production", WEBHOOK_SIGNING_SECRET: "whsec_x" }).webhookSigningSecret).toBe("whsec_x");
    // dev mode stays available everywhere else
    expect(parseConfig({ NODE_ENV: "development" }).webhookSigningSecret).toBeUndefined();
  });

  it("rejects an unknown queue driver", () => {
    expect(() => parseConfig({ QUEUE_DRIVER: "redis" })).toThrow(/QUEUE_DRIVER/);
  });

  it("derives the CRM provisioning URL from the receipts URL", () => {
    expect(crmProvisionUrl("https://crm.example.com/api/receipts")).toBe("https://crm.example.com/api/stress");
  });
});
