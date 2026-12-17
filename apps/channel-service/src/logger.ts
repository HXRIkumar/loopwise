/**
 * Structured logger — pino JSON lines (one per event) so production logs are queryable; LOG_PRETTY=true
 * renders them human-readable for local dev. The `log.info/warn/error(msg, ctx)` shape predates pino
 * and is kept so call sites don't churn.
 */
import pino from "pino";
import { CONFIG } from "./config";

export const logger = pino({
  level: CONFIG.logLevel,
  base: { service: "channel-service" },
  timestamp: pino.stdTimeFunctions.isoTime,
  formatters: { level: (label) => ({ level: label }) },
  ...(CONFIG.logPretty
    ? { transport: { target: "pino-pretty", options: { translateTime: "HH:MM:ss.l", ignore: "pid,hostname,service" } } }
    : {}),
});

type Ctx = Record<string, unknown>;

export const log = {
  info: (msg: string, ctx?: Ctx) => logger.info(ctx ?? {}, msg),
  warn: (msg: string, ctx?: Ctx) => logger.warn(ctx ?? {}, msg),
  error: (msg: string, ctx?: Ctx) => logger.error(ctx ?? {}, msg),
};
