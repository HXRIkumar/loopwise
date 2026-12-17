/**
 * Registers the OpenTelemetry SDK with whichever trace sinks are configured. Called once at server
 * start from `src/instrumentation.ts`. With nothing configured it registers nothing, so spans stay
 * no-ops and cost nothing.
 *
 *   LANGFUSE_PUBLIC_KEY + LANGFUSE_SECRET_KEY (+ LANGFUSE_BASE_URL)  → Langfuse (cloud or self-hosted)
 *   OTEL_EXPORTER_OTLP_ENDPOINT / OTEL_EXPORTER_OTLP_TRACES_ENDPOINT → any OTLP/HTTP backend
 *                                                                      (Arize Phoenix, Jaeger, Tempo…)
 * Both can be on at once.
 */
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { BatchSpanProcessor, type SpanProcessor } from "@opentelemetry/sdk-trace-base";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from "@opentelemetry/semantic-conventions";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { logger } from "@/lib/logger";

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE = /(?:\+?\d[\d\s-]{8,}\d)/g;

/** Redact emails and phone numbers from anything sent to Langfuse (only matters when content capture is on). */
export function maskPII(data: unknown): unknown {
  if (typeof data === "string") return data.replace(EMAIL, "[email]").replace(PHONE, "[phone]");
  return data;
}

let registered: string[] | null = null;

export function registerTelemetry(): string[] {
  if (registered) return registered;
  const processors: SpanProcessor[] = [];
  const sinks: string[] = [];

  if (process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY) {
    processors.push(new LangfuseSpanProcessor({ mask: ({ data }) => maskPII(data) }));
    sinks.push("langfuse");
  }
  if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT || process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) {
    processors.push(new BatchSpanProcessor(new OTLPTraceExporter()));
    sinks.push("otlp");
  }

  registered = sinks;
  if (processors.length === 0) {
    logger.info("tracing disabled (no LANGFUSE_* or OTEL_EXPORTER_OTLP_* configured)");
    return sinks;
  }

  const provider = new NodeTracerProvider({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: process.env.OTEL_SERVICE_NAME ?? "loopwise-crm",
      [ATTR_SERVICE_VERSION]: process.env.npm_package_version ?? "0.1.0",
    }),
    spanProcessors: processors,
  });
  provider.register();
  logger.info({ sinks }, "tracing enabled");
  return sinks;
}
