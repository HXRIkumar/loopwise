/**
 * Structured JSON logging (pino). One line per event, machine-parseable, with PII paths redacted.
 * Pretty-printing is a viewer concern: pipe through `npx pino-pretty` locally if you want colours.
 */
import pino from "pino";

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === "test" ? "silent" : "info"),
  base: { service: "crm" },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      "*.email",
      "*.phone",
      "*.password",
      "*.passwordHash",
      "*.authorization",
      "*.cookie",
      "req.headers.authorization",
      "req.headers.cookie",
    ],
    censor: "[redacted]",
  },
});

export type Logger = typeof logger;
