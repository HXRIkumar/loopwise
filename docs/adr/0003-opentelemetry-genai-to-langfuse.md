# 0003 — Tracing: OpenTelemetry GenAI semantics, exported to Langfuse or any OTLP backend

**Status:** accepted · 2026-12-18

## Context

Every LLM and tool call needs latency, tokens and cost, visible per request and in aggregate. Vendor SDKs (Langfuse, LangSmith, Helicone) each want their own instrumentation.

## Decision

- Code depends only on `@opentelemetry/api`. One **decorator** around the provider traces every model call; one **executor** traces every tool call; each agent run is a root span.
- Attributes follow the OpenTelemetry **GenAI semantic conventions**, plus the `langfuse.*` attributes Langfuse reads.
- `instrumentation.ts` registers exporters from env: Langfuse (`LANGFUSE_*`) and/or any OTLP endpoint. Nothing configured → no-op spans.
- Message content is attached only when `OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT=true`, PII-masked for every exporter.
- Spans are flushed with `after()` once each response is sent, through the global provider (route bundles don't share module state).
- Run-level metrics are *also* stored in Postgres (`AgentRun`), so AI Ops works with no tracing backend.

## Alternatives

- *Langfuse SDK directly* — simpler, but locks instrumentation to one vendor.
- *Logs only* — no span tree, no per-call latency attribution.

## Consequences

- Swap Langfuse for Phoenix, Jaeger, Tempo or Datadog with env vars only.
- Two gotchas encoded in code and tests: duplicate `@opentelemetry/api` copies silently disable tracing (pinned), and `inSpan` must not overwrite an ERROR status with OK.
