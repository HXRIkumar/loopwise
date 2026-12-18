# Loop — Project Overview (the 5-minute version)

> **Note (2026-12-18):** written before the overnight hardening. Where it differs, the [README](README.md) is current: the channel service now uses a durable Postgres queue (pg-boss) with a dead-letter queue and replay, not an in-memory queue, and the agent has long-term memory, a live verifier, evals in CI, tracing and an MCP server. See also [`docs/adr/`](docs/adr/README.md).

**Loop is an AI marketing co-pilot for StyleArc** (a fictional mid-market Indian D2C fashion label). It helps a marketer decide *who* to talk to, *what* to say, *which channel* to use — then reaches them and **proves revenue impact**.

## The product bet
A **closed, human-in-the-loop loop**: the agent **proposes** a full campaign (audience + message + channel + expected impact) and shows the data behind its reasoning → the marketer **approves** → the system **executes** through a realistic delivery pipeline → it **attributes** the revenue → it **learns** from the outcome to sharpen the next proposal. The agent is the hero, but it **never sends anything unsupervised** — a human approves every campaign.

```
PROPOSE ─▶ APPROVE ─▶ EXECUTE ─▶ ATTRIBUTE ─▶ LEARN ─▶ (sharper) PROPOSE
 agent      human      pipeline    last-touch   grounded
```

## Architecture (in a few sentences)
Two services by design. A **serverless Next.js CRM** (Vercel) holds the UI, API routes, the agent, and the data layer. A **persistent Express "channel service"** (Render) holds the delivery pipeline — a queue, a long-running worker, and lifecycle timers — because serverless can't host those. The CRM fires a batch (`POST /send/batch`); the channel service emits **out-of-order lifecycle events** over random delays and calls back (`POST /api/receipts`); the CRM ingests them **idempotently**, derives each communication's status with a **pure reducer**, and on conversion creates an **attributed order**. Data is **Supabase Postgres** via Prisma; the funnel updates live via Supabase Realtime (3s polling fallback).

## Key features
- **Agentic proposals with explainable reasoning + a live Activity Trace.** A provider-agnostic LLM agent reads real data via tools, grounds every claim in tool results, and streams each step (tool calls, results, retries) over SSE. It only persists a `PROPOSED` campaign — the human approves.
- **A genuinely engineered delivery service.** In-memory queue + bounded-concurrency worker, channel-differentiated outcome simulation, out-of-order async lifecycle events, **idempotent receipts** (dedupe on a unique event id), a **reconciling reducer** (status = max-rank over the full event log → ordering/duplicate-proof), retries with exponential backoff, and a dead-letter.
- **Last-touch revenue attribution** within a 7-day window, split attributed-vs-organic, rolled up per channel/persona/campaign.
- **A learning loop.** Real fired-campaign outcomes become a confidence-aware per-channel model (with sample sizes + low-confidence flags) — the single source of truth behind both the agent's grounding tool and the "What Loop learned" UI.
- **Channel recommendation** in the manual builder (same grounded model) + a chip-driven **AI Content Studio** (on-brand copy via the real LLM; on-brand images from a curated library behind an `ImageProvider` interface, honestly labelled).

## Main tradeoffs (deliberate, defensible)
- **Channels are simulated** (no real messaging provider, per the brief) — but with *channel-differentiated* probabilities so analytics and the agent's choices carry real signal. The engineering around it is real.
- **Images are a curated on-brand library**, not live generation — behind a provider interface a real image model would slot into; labelled as a prototype in the UI.
- **LLM is provider-agnostic**; OpenAI is live, Gemini is live-but-quota-limited, Anthropic is a typed stub. (The interface let us switch providers with one env var when one rate-limited.)
- **Last-touch, single-window attribution** (clarity over multi-touch completeness); **single-marketer, no auth**; the channel service's queue/metrics are **in-memory** (durable queue at scale).

## Deploy setup
CRM → **Vercel** (region-pinned `bom1`, co-located with the DB). Channel service → **Render** (Singapore). DB → **Supabase Postgres** (pooled URL at runtime, direct URL for migrations). Secrets are server-side only; only `.env.example` is committed. The two services hold each other's URLs; Render's free-tier cold start is handled with a wake-poll + idempotent re-fire + a friendly "Fire again" UI prompt.

---
*Deeper: `PROJECT-DEEP-DIVE.md` (the whole codebase, file by file) · `AI-WORKFLOW.md` (how it was built with AI) · `DEPLOY.md` (deployment).*
