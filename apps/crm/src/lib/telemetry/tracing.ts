/**
 * OpenTelemetry helpers for LLM and tool spans.
 *
 * Code only talks to `@opentelemetry/api`, so with no SDK registered every span is a no-op (zero
 * cost in tests and in deployments without a backend). `instrumentation.ts` registers the SDK and
 * picks exporters from env: Langfuse when its keys are set, any OTLP backend (Phoenix, Jaeger,
 * Grafana Tempo, Honeycomb…) when OTEL_EXPORTER_OTLP_ENDPOINT is set.
 *
 * Attributes follow the OpenTelemetry GenAI semantic conventions (`gen_ai.*`), plus the
 * `langfuse.*` attributes Langfuse reads to render generations with token usage and cost.
 */
import { trace, SpanStatusCode, ProxyTracerProvider, type Attributes, type Span } from "@opentelemetry/api";

export const TRACER_NAME = "loopwise";
export const tracer = trace.getTracer(TRACER_NAME, "1.0.0");

/**
 * Message content can include customer names and phone numbers, so it is only attached to spans
 * when explicitly enabled (the variable name is the one the GenAI semantic conventions define).
 */
export function captureContent(): boolean {
  return process.env.OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT === "true";
}

const MAX_ATTR_CHARS = 16_000;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// Indian mobile numbers, with or without +91 — not any digit run, so ISO dates and amounts survive
const PHONE = /\+?91[\s-]?[6-9]\d{4}[\s-]?\d{5}(?!\d)|(?<!\d)[6-9]\d{4}[\s-]?\d{5}(?!\d)/g;

/** Redact emails and phone numbers. Applied to all captured content, whatever the exporter. */
export function maskPII(text: string): string {
  return text.replace(EMAIL, "[email]").replace(PHONE, "[phone]");
}

/**
 * JSON-encode a payload for a span attribute: PII-masked, and truncated so one span can't blow the
 * export batch. Only called when content capture is on.
 */
export function toAttr(value: unknown): string {
  let s: string;
  try {
    s = typeof value === "string" ? value : JSON.stringify(value);
  } catch {
    s = String(value);
  }
  s = maskPII(s);
  return s.length > MAX_ATTR_CHARS ? `${s.slice(0, MAX_ATTR_CHARS)}…[truncated ${s.length - MAX_ATTR_CHARS} chars]` : s;
}

/** Drop undefined/null so spans only carry real values. */
export function cleanAttrs(attrs: Record<string, string | number | boolean | undefined | null>): Attributes {
  const out: Attributes = {};
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) out[k] = v;
  return out;
}

/**
 * Run `fn` inside an active span. The span is ended exactly once; a thrown error marks it ERROR and
 * is re-thrown unchanged, so tracing can never change control flow.
 */
const failedSpans = new WeakSet<Span>();

/**
 * Mark a span as failed without throwing (e.g. a tool error handed back to the model). inSpan won't
 * overwrite it with OK afterwards — in the OTel SDK a later OK would replace ERROR.
 */
export function markSpanError(span: Span, message: string): void {
  failedSpans.add(span);
  span.setStatus({ code: SpanStatusCode.ERROR, message: message.slice(0, 500) });
}

export function inSpan<T>(name: string, attrs: Attributes, fn: (span: Span) => Promise<T>): Promise<T> {
  return tracer.startActiveSpan(name, { attributes: attrs }, async (span) => {
    try {
      const result = await fn(span);
      if (!failedSpans.has(span)) span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      span.recordException(err);
      span.setStatus({ code: SpanStatusCode.ERROR, message: err.message.slice(0, 500) });
      throw e;
    } finally {
      span.end();
    }
  });
}

/** The current trace id (hex), or null when no SDK is recording. Stored on AgentRun to deep-link. */
export function currentTraceId(): string | null {
  const ctx = trace.getActiveSpan()?.spanContext();
  if (!ctx || !ctx.traceId || /^0+$/.test(ctx.traceId)) return null;
  return ctx.traceId;
}

/**
 * Export buffered spans now. Batch processors hold spans for a few seconds; on serverless (the
 * function freezes after the response) or during a deploy they would be lost. Call it from
 * `after()` at the end of LLM-heavy requests. Goes through the GLOBAL provider, because Next.js
 * bundles instrumentation.ts separately from route handlers. No-op when tracing is off.
 */
export async function flushTelemetry(): Promise<void> {
  const global = trace.getTracerProvider();
  const real = global instanceof ProxyTracerProvider ? global.getDelegate() : global;
  const flushable = real as { forceFlush?: () => Promise<void> };
  if (typeof flushable.forceFlush === "function") await flushable.forceFlush().catch(() => {});
}
