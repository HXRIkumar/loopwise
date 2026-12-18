# 0008 — Typed provider failures and a circuit breaker

**Status:** accepted · 2026-12-18

## Context

When the OpenAI account ran out of credits mid-session, the adapter retried the 429 three times per call and the agent told marketers it was "rate-limited". Quota exhaustion and rate limiting share a status code but need opposite handling.

## Decision

- `LLMError` with a `kind`: `quota_exhausted`, `auth`, `rate_limited`, `unavailable`, `bad_request`, classified from the error *code*, not the status.
- Quota and auth failures are never retried; genuine rate limits still retry (honouring `Retry-After`).
- A **circuit breaker** per process (on `globalThis`, because Next.js bundles routes separately) opens for a cooldown on quota/auth failures, or briefly after repeated outages; while open, calls fail fast without leaving the process.
- The agent's degraded reply is specific and actionable per kind; AI Ops shows a "model calls paused" banner.

## Consequences

- No wasted requests or misleading messages when the account is out of credits (verified live: 0.96 s for the first call, 0.06 s fail-fast for the next).
- A natural next step is a fallback provider chain behind the same interface.
