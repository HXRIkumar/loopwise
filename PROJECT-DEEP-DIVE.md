# Loop — Project Deep Dive

> **Note (2026-12-18):** written before the overnight hardening. Where it differs, the [README](README.md) is current: the channel service now uses a durable Postgres queue (pg-boss) with a dead-letter queue and replay, not an in-memory queue, and the agent has long-term memory, a live verifier, evals in CI, tracing and an MCP server. See also [`docs/adr/`](docs/adr/README.md).

> A complete, honest walkthrough of the entire codebase, written so that reading this one file teaches you the whole project and lets you defend any part in a live review. It is candid about what is **real** vs **stubbed/simulated** so you never overclaim.

**Loop** is an AI marketing co-pilot for **StyleArc** (a fictional mid-market Indian D2C fashion label). The agent finds a revenue opportunity, **proposes** a full campaign (audience + message + channel + expected impact) with its reasoning shown, a human **approves**, the system **executes** through a realistic delivery pipeline, **attributes** the revenue, and **learns** from the outcome to sharpen the next proposal.

---

## 0. How to read this

The product is one **closed loop**: `propose → approve → execute → attribute → learn → (sharper) propose`. Most of the engineering depth lives in three places — (1) the **agent** and its provider-agnostic LLM layer, (2) the **channel/delivery service** with idempotent out-of-order receipts and a pure reducer, and (3) **attribution + the learning loop**. The rest is a clean Next.js CRM around them. Section 3 traces the whole loop through the actual files; sections 4–9 go file-by-file.

### What is real vs simulated (read this first — don't overclaim)
- **Channel delivery is simulated**, by design (the brief forbids a real messaging provider). Our own Express service models *channel-differentiated* outcome probabilities and emits lifecycle events out-of-order over random delays. The *engineering* around it (queue/worker, idempotent receipts, reducer, retries, dead-letter, attribution) is real.
- **Image generation is a curated library, not a live model.** A `LibraryImageProvider` serves on-brand PNGs behind an `ImageProvider` interface; the `ModelImageProvider` is a typed stub. Labelled honestly in the UI.
- **LLM providers:** OpenAI is the live provider; Gemini is implemented but quota-limited; **Anthropic is a typed stub that throws**. The point is the provider-agnostic interface.
- **The agent's `draft_message` tool is deterministic** (a template, no LLM call). Separately, the **Content Studio "Generate Text" uses the real LLM** (`getProvider().runTurn`).
- **In-memory queue + dead-letter** in the channel service (lost on restart) — at scale this is BullMQ/Redis or SQS.
- **Attribution is last-touch within a 7-day window** — the single converting communication is credited fully; no multi-touch.

---

## 1. Monorepo structure & why it's split

npm workspaces:

```
loopwise/
├── apps/
│   ├── crm/              # Next.js 16 (App Router) — UI + API routes + agent + data layer
│   └── channel-service/  # Express + TS — the simulated delivery pipeline (queue + worker + receipts)
├── README.md · AI-WORKFLOW.md · DEPLOY.md · BUILD-LOG.md · PROJECT-OVERVIEW.md · this file
```

**Why two services, not one?** The delivery pipeline needs a **long-running worker, an in-memory queue, and timers that fire over seconds** to emit lifecycle events. Serverless functions (Vercel) can't hold any of that — they're request-scoped and freeze between invocations. So the channel service is a **persistent Express host** (Render); the CRM stays a clean serverless app (Vercel). They talk over HTTP: CRM → `POST /send/batch`; channel → `POST /api/receipts` back. This split is also honest to how real CRMs integrate messaging providers (you call out; they call back via webhooks).

**Stack.** CRM: Next.js 16 App Router (RSC + route handlers), React 19, TypeScript strict, Tailwind v4 + Radix/shadcn-style primitives, Recharts, Prisma 6, Supabase Postgres (+ Realtime), Zod. Channel service: Express 4, Zod, TypeScript. Hosting: Vercel (CRM) · Render (channel service) · Supabase (DB).

---

## 2. The data model — `apps/crm/prisma/schema.prisma`

Postgres via Prisma. **Runtime uses the pooled (pgbouncer) URL; migrations use the direct URL** (`datasource.url` / `directUrl`) — pooled connections are needed because serverless spins up many short-lived clients.

### Enums
- `Persona` — `HIGH_SPENDER | DORMANT | NEW | DISCOUNT_HUNTER | BRAND_LOYAL`. The five customer archetypes the seed and segmentation revolve around.
- `Channel` — `WHATSAPP | SMS | EMAIL | RCS`. The four simulated channels.
- `OrderChannel` — `ONLINE | OFFLINE` (where an order happened; mostly cosmetic).
- `CampaignStatus` — `PROPOSED | APPROVED | SENDING | COMPLETED | FAILED`. The campaign lifecycle (drives everything from the fire guard to opportunity status).
- `CommStatus` — `QUEUED | SENT | DELIVERED | OPENED | READ | CLICKED | CONVERTED | FAILED`. **Doubles as the funnel order AND the `CommunicationEvent.type`.** Rank order (for the reducer): `QUEUED < SENT < DELIVERED < OPENED < READ < CLICKED < CONVERTED`; `FAILED` is terminal-unless-superseded.

### Models
- **`Customer`** — `id, name, email (unique), phone, persona, ltv (₹ int, derived from orders), totalOrders, lastOrderDate?, preferredChannel, createdAt`. Relations: `orders[]`, `communications[]`. Indexed on `persona` and `preferredChannel` (the two columns segmentation filters on most). `ltv`/`totalOrders`/`lastOrderDate` are **denormalized rollups** kept current so segment previews and opportunities are fast (no per-query order aggregation) — they're bumped on each attributed conversion (see `receipts.ts`).
- **`Order`** — `id, customerId, amount (₹ int), category, channel (OrderChannel), createdAt, attributedCommunicationId?`. Relations: `customer` (cascade delete), `attributedCommunication?` (the last-touch link — nullable). Indexes: `customerId`, `attributedCommunicationId`, `createdAt`. **`attributedCommunicationId` is the entire attribution model**: a non-null value means "this order was driven by that communication's conversion." Orders with it null are *organic*. (Important relational nuance: the FK to `Communication` is optional → on delete it's `SET NULL`, so deleting a campaign un-attributes its orders rather than deleting them — revenue is never destroyed, only re-classed organic.)
- **`Segment`** — `id, name, description?, filterJson, createdAt`. A saved audience filter. Present in the schema but lightly used (campaigns store their own frozen filter snapshot instead — see below); kept for a future saved-segments feature.
- **`Campaign`** — `id, name, goal, segmentSnapshotJson (frozen filter + audience at propose-time), audienceSize, messageTemplate, offer?, channel, expectedImpactJson? (agent's prediction), reasoningJson? (agent's shown reasoning + cited data), status, createdAt`. Relation: `communications[]`. Indexed on `status`. The **`segmentSnapshotJson` is deliberately frozen** so a campaign always targets the audience it was proposed for, even if customers change later; `reasoningJson`/`expectedImpactJson` are what the UI renders as "Why this campaign" + "Expected impact."
- **`Communication`** — `id, campaignId, customerId, renderedMessage, channel, status (default QUEUED, derived by the reducer), settledAt?, createdAt, updatedAt`. Relations: `campaign` (cascade), `customer` (cascade), `events[]`, `attributedOrders[]`. Indexed on `campaignId`, `customerId`, `status`. One row per (campaign, customer) send. **`status` is never set directly from a single event — it's *derived* by the reducer from the full event log.** `settledAt` is stamped once when the lifecycle's final event arrives.
- **`CommunicationEvent`** — `id, communicationId, providerEventId (UNIQUE), type (CommStatus), occurredAt, receivedAt, final`. Append-only log. **`providerEventId UNIQUE` is the idempotency key** — a duplicate receipt can't insert twice. Indexed on `communicationId`. This is the **source of truth**; `Communication.status` is a derived cache of it.
- **`AgentRun`** — `id, prompt, decisionJson, reasoningJson, traceJson? (the full ordered Activity Trace), campaignId?, provider, createdAt`. Persists every agent run so a past proposal's reasoning + trace can be re-opened on the campaign detail page. Indexed on `campaignId`.

**Why an event log + derived status (not just a status column)?** Because events arrive **out of order and possibly duplicated** (simulating real provider webhooks). Mutating a status column per event is fragile (a late `DELIVERED` could clobber a `CONVERTED`). Treating events as an append-only log and deriving status as a pure function of all events makes ordering and duplicates *naturally* correct. This is the heart of the design (see §6).

---

## 3. The end-to-end flow (the spine) — traced through real files

This is the whole product. Follow it once and the rest is detail.

1. **Opportunity → prompt.** Dashboard (`app/page.tsx`) renders 1–2 open opportunities from `lib/opportunities-data.ts → computeOpportunities`. Each has a `suggestedPrompt`; "Ask Loop" deep-links to `/loop?prompt=…`.
2. **Propose.** `/loop` (`app/loop/page.tsx` → `components/chat-panel.tsx`) POSTs to **`/api/agent`**, which calls `lib/agent/agent.ts → runAgent` → `lib/agent/loop.ts → runAgentLoop`. The loop talks to `getProvider()` (the live LLM) and runs tools: `get_campaign_learnings` (grounding) → `analyse_audience` (sizing) → optionally `draft_message` → **`propose_campaign`**, which calls `lib/campaigns.ts → createCampaign` and persists a `Campaign` with `status = PROPOSED`. Every step streams over **SSE** as an Activity Trace.
3. **Approve.** Campaign detail (`app/campaigns/[id]/page.tsx`) → `components/campaign-actions.tsx` → `POST /api/campaigns/[id]/approve` → `approveCampaign` flips `PROPOSED → APPROVED`.
4. **Fire.** Same component → `POST /api/campaigns/[id]/fire` → `lib/campaigns.ts → fireCampaign`: resolves the audience, creates `Communication` rows (status `QUEUED`) **once**, calls `lib/channel.ts → wakeChannel()` then `sendBatchToChannel()` → `POST {CHANNEL_SERVICE_URL}/send/batch`. Only flips the campaign to `SENDING` *after* the batch is accepted (so a failed dispatch leaves it `APPROVED` and re-firing is safe).
5. **Deliver (channel service).** `server.ts` 202-accepts and enqueues each send; `queue.ts → DeliveryWorker` drains with bounded concurrency; for each job `simulator.ts → buildTimeline(channel)` rolls the channel's probabilities into a lifecycle (`SENT → DELIVERED → … → CONVERTED`, or `FAILED`) and schedules each event as an independent timer with a **random 2–10s delay** → events fire **out of order**.
6. **Receipts (back to CRM).** Each timer calls `receipts-client.ts → deliverReceipt` → `POST {CRM}/api/receipts` (bounded concurrency, 4 retries w/ backoff, dead-letter on exhaustion). The CRM route → `lib/receipts.ts → ingestReceipt`: **idempotently** appends the event (`providerEventId` unique), **re-derives** the communication's status via `lib/reducer.ts → deriveStatus`, and on `CONVERTED` creates exactly one attributed `Order` + bumps the customer's LTV. When all comms settle, the campaign flips `SENDING → COMPLETED`.
7. **Funnel (live).** Campaign detail subscribes via Supabase Realtime (3s polling fallback) and renders `lib/funnel.ts → computeCampaignFunnel`.
8. **Attribute.** Revenue rolls up through `lib/analytics.ts` (attributed = orders with a non-null `attributedCommunicationId`; organic = the rest), split per channel/persona/campaign.
9. **Learn.** `lib/learnings-data.ts → getCampaignLearnings` aggregates fired campaigns into confidence-aware per-channel performance — the single source of truth behind both the agent's `get_campaign_learnings` tool **and** the "What Loop learned" panel.
10. **Sharper proposal.** Next time the agent calls `get_campaign_learnings` first and grounds its channel choice in real outcomes → the loop closes.

---

## 4. The agent — `apps/crm/src/lib/agent/` + `lib/llm/`

### 4.1 The provider-agnostic LLM interface — `lib/llm/`
- **`types.ts`** — the neutral contract the loop talks to:
  - `LLMProvider { name; runTurn({ system, messages, tools }): Promise<LLMTurn> }`
  - `ChatMessage` = `user | assistant (with optional toolCalls) | tool (with toolCallId)`.
  - `ToolSpec { name, description, inputSchema (JSON Schema) }` — JSON Schema is the common denominator across vendors.
  - `LLMTurn { text, toolCalls, stop: "tool_use" | "end" }`.
- **`index.ts → getProvider()`** — switches on env `LLM_PROVIDER` (default `openai`), caches the instance. `openai` and `groq` both use the **same OpenAI-compatible adapter** (only base URL/key/model differ); `gemini` uses the Gemini adapter; `anthropic` is the stub.
- **`openai.ts → OpenAIProvider`** — fetch-based (no SDK). Maps neutral messages to OpenAI's shape (system as a leading message, tool calls echoed back, tool results as `role:"tool"`), sends tools as `type:"function"` with the JSON-Schema `parameters`. Parses tool-call `arguments` (which arrive as a JSON **string**). Retries on `429` (honoring Retry-After) and Groq's transient `tool_use_failed`. **Sets `parallel_tool_calls: false`** — the single most important anti-hallucination lever (see below).
- **`gemini.ts → GeminiProvider`** — maps to Gemini's `contents`/`functionCall`/`functionResponse` shape (user+model roles only, system → `systemInstruction`), sanitizes the JSON Schema to Gemini's allowed keyword subset, retries on quota errors. Live but quota-limited.
- **`anthropic.ts`** — typed stub that throws "provider not configured." The interface is the point; implementing it is a one-file change.

**Why this matters / the real payoff:** because the loop only ever sees `LLMProvider`, the live provider moved **Gemini → Groq → OpenAI by changing one env var**, with zero loop changes, when providers rate-limited or under-performed.

### 4.2 The loop — `lib/agent/loop.ts`
`runAgentLoop({ provider, tools, system, messages, maxTurns = MAX_TURNS })`, `MAX_TURNS = 5` (a Vercel-timeout guard). Each turn:
1. `provider.runTurn(...)`. If `stop === "end"` or no tool calls → that text is the final answer, break.
2. Otherwise emit the model's between-step narration (`emitReasoning`), append the assistant's tool-call turn, then for **each tool call**: emit a `running` step row, validate + run the tool (`tools[name].run(args)`, errors caught → `ok:false`), emit the resolved step row with a one-line `summarizeToolResult` + elapsed ms, append the tool result. If the tool was `propose_campaign` and succeeded, capture the `ProposedCampaign`.
3. It's **dependency-injected** (provider + tools passed in) → unit-tested with a mock provider, no network (`loop.test.ts`).

Returns `AgentResult { finalText, proposedCampaign, toolTrace, turns, provider, hitTurnLimit }`.

### 4.3 The tools & system prompt — `lib/agent/tools.ts`, `agent.ts`
Each `Tool = { spec: ToolSpec; run(args) }`; every input is **Zod-validated** before touching the DB. `TOOLS`:
- **`analyse_audience`** — sizes/profiles a segment via `previewSegment()`; returns count, avg/total LTV, persona breakdown, sample.
- **`get_campaign_learnings`** — **PRIMARY grounding.** Returns the confidence-aware per-channel model from `getCampaignLearnings()`. The system prompt tells the agent to call this *first* and *not* also call `get_past_performance` (to avoid citing two summaries that could contradict).
- **`get_past_performance`** — simpler channel rollup from `getInsights()` (kept; superseded by learnings for proposals).
- **`draft_message`** — **deterministic** on-brand copy via `composeCopy()` (no LLM call): tone-aware opener + persona-aware hook + `{name}`/`{offer}` placeholders. (The Content Studio's text tab uses the real LLM instead — §9.)
- **`propose_campaign`** — the deliverable. Zod-validates, calls `createCampaign()`, persists `PROPOSED`. **Never sends.**

`agent.ts` holds `SYSTEM_PROMPT` (the verbatim instructions: call learnings first, cite real numbers, never invent, one campaign per request, human-in-the-loop, StyleArc voice) and `runAgent()` — the API entry point that wires `getProvider()` + `TOOLS` + the prompt, runs inside `withTrace` so steps stream live, **persists an `AgentRun`** (with the full trace), and **degrades gracefully** (on a quota/`429` error it returns a friendly message and still records the run, so the UI never hard-fails).

**`parallel_tool_calls: false` — why it exists.** A smaller model was caught (by reading the live trace) emitting audience numbers that didn't match what `analyse_audience` returned — it had batched its tool calls and filled gaps with plausible-but-invented figures. Forcing one tool per turn means every decision is grounded on the *previous* tool's real result before the next call. Combined with the prompt's "always base claims on tool results — never invent numbers," it's the anti-hallucination backbone.

### 4.4 The Activity Trace — `lib/agent/trace.ts`, `trace-bus.ts`
- **`trace.ts`** is pure and isomorphic (no node-only imports) so server and client fold events *identically* and can never diverge. `applyTraceEvent(entries, event)` upserts step rows by `stepIndex` (so `running → done` lands in the same row) and appends reasoning. `summarizeToolResult` turns a raw tool result into a one-liner ("`123 NEW customers · avg LTV ₹5,000`", "`best = RCS 4% · 3 channels`", "`'Win-back' → ready to approve`").
- **`trace-bus.ts`** is a server-only `AsyncLocalStorage` emitter: `withTrace(emit, fn)` runs the loop with an active sink; `emitStep`/`emitReasoning`/`nextStepId` let code deep in the stack (even an LLM adapter mid-retry) reach the active stream **without threading a callback through the `LLMProvider` interface**. `/api/agent` forwards these as SSE *and* folds them into the trace it persists — so the live feed and the saved trace are the same data.

---

## 5. The channel service — `apps/channel-service/src/`

A real async pipeline that *simulates* delivery.

- **`server.ts`** — Express app. `POST /send` (single) and `POST /send/batch` (up to 5000) 202-accept and enqueue; `POST /stress?count=N` asks the CRM to provision N real communications then drains them (load testing); `GET /health` exposes queue depth + throughput metrics + dead-letter size; `GET /dead-letter` lists exhausted receipts.
- **`config.ts`** — the **`CHANNEL_PROFILES`** (the only place channels differ): conditional probabilities per channel, e.g. WhatsApp `{delivered .92, opened .8, readOfOpened .7, clickedOfRead .3, convertedOfClicked .12}`, SMS `{.97, .55, .6, .12, .1}`, Email `{.88, .4, .65, .18, .11}`, RCS `{.9, .7, .68, .25, .12}`. These make "WhatsApp beats SMS for dormant high-LTV" *true in the data*, so analytics and the agent's channel choices have real signal. Also `EVENT_DELAY_MIN/MAX_MS = 2000/10000` (the out-of-order band), `RETRY_BACKOFFS_MS = [500,1000,2000,4000]`, and `CONFIG` (`port`, `crmReceiptsUrl`, `requestTimeoutMs 12s`, `workerConcurrency 8`, `receiptConcurrency 10`).
- **`queue.ts`** — `Queue<T>` (in-memory FIFO; "at scale → BullMQ/SQS") + `DeliveryWorker`: `pump()` drains while `active < concurrency`, `process(job)` waits a small accept latency, calls `buildTimeline(channel)`, and schedules each event as a `setTimeout(deliverReceipt, event.delayMs)`. **A persistent worker holding timers is exactly what serverless can't do** — the reason this is a separate service.
- **`simulator.ts → buildTimeline(channel)`** — rolls the channel's probabilities to decide how far the message gets, materializes one `SimEvent` per reached stage (or `FAILED` if undelivered). `occurredAt` is **monotonic** (true chronology) but each event's `delayMs` is **independently random** → the POSTs arrive out of order. `final:true` only on the last stage. Each event gets a UUID `providerEventId`.
- **`receipts-client.ts → deliverReceipt`** — POSTs each receipt to `{CRM}/api/receipts` behind a **bounded-concurrency semaphore** (`receiptConcurrency`, default 10 — so a campaign-sized burst can't exhaust the CRM's DB pool), with **up to 4 retries on exponential backoff**; permanent 4xx (except 408/429) or exhausted retries → **dead-letter** (so nothing is silently lost). Updates `state.ts` metrics.
- **`state.ts`** — in-memory `metrics` (`sendsAccepted`, `eventsScheduled`, `eventsDeliveredOk`, `eventsRetried`, `eventsDeadLettered`, `byStatus`) + a bounded `deadLetter[]`. **In-memory ⇒ lost on restart** (honest tradeoff; a durable DLQ at scale). `logger.ts` is one-line structured logging.

---

## 6. Receipts, the reducer, and attribution — the CRM ingestion centerpiece

### 6.1 `lib/reducer.ts → deriveStatus(events)` (pure)
Ranks `QUEUED 0 … CONVERTED 6`, `FAILED -1`. Status = the **max rank** over all events. `FAILED` is returned only if no positive event (rank ≥ `DELIVERED`) proves delivery — so a stray `FAILED` can't override a real `CONVERTED`. Because it's `max` over the full set, **out-of-order and duplicate events are correct with zero special-casing.** Pure + type-only import → unit-tested (`reducer.test.ts`), runnable anywhere. `isTerminalStatus` = CONVERTED or FAILED.

### 6.2 `lib/receipts.ts → ingestReceipt(input)` (idempotent)
The handler `/api/receipts` calls. Steps:
1. **Idempotent append** — insert the `CommunicationEvent`; a duplicate `providerEventId` is caught (unique violation) → `deduped = true`, but it **still continues** (self-healing: if a prior attempt inserted the event then 500'd before updating status, the retry re-derives and fixes it).
2. **Re-derive status** from the full event log via `deriveStatus` — *always*, even on dedup.
3. **Update the communication** (status; stamp `settledAt` once if `final`) — outside any long transaction (reads happen outside too).
4. **On `CONVERTED`** — create **exactly one** attributed `Order` (amount from `realisticOrderAmount`) and bump the customer's `ltv`/`totalOrders`/`lastOrderDate`, inside a **short transaction** (env `PRISMA_TX_TIMEOUT_MS` 20s / `PRISMA_TX_MAX_WAIT_MS` 10s — tuned for a pooled DB over high latency). A re-check inside the tx + a caught unique violation make it safe against concurrent/retried receipts.
5. **Campaign completion** — when no unsettled comms remain, `updateMany(SENDING → COMPLETED)` (idempotent; fires once).

The earlier-seen P2028 "transaction timeout" failures over a VPN were fixed exactly here: reads moved outside the tx, the tx scope minimized to `order.create` + the LTV bump, and the timeout raised via env.

### 6.3 `lib/attribution.ts`
`ATTRIBUTION_WINDOW_DAYS = 7`. On `CONVERTED` we create an order stamped "now" (within the window of the click that drove it) → it counts as attributed. `realisticOrderAmount(customer)` anchors on the customer's historical AOV (±30%, clamped ₹800–15,000, rounded to ₹100; mid-band fallback for no history) so attributed revenue looks plausible. `pickCategory()` picks from `["Tops","Denim","Dresses","Accessories","Footwear"]`. **Honest tradeoff:** real attribution weighs multiple touches and de-dups across overlapping campaigns; we credit the single last converting communication fully — defensible for a single-marketer CRM and easy to reason about.

---

## 7. Analytics, segmentation, campaigns, funnel, render

- **`lib/analytics.ts`** — the rollup layer behind `/analytics`, `/api/insights`, and the learning loop. `channelPerformance()` (per-channel funnel + attributed revenue), `overallFunnel()`, `personaDistribution()`, `revenueSplit()` (attributed vs organic + `attributedShare`), `revenueByMonth()` (12-month buckets), `campaignPerformance()`, and `getInsights()` (everything + a headline naming the best-converting channel). Attributed = orders whose `attributedCommunication.channel` matches; organic = the rest.
- **`lib/segment.ts`** — `SegmentFilterSchema` (Zod, strict): `personas?, minDaysSinceOrder?, maxDaysSinceOrder?, minLtv?, maxLtv?, minOrders?, maxOrders?, preferredChannel?`. `buildCustomerWhere()` translates it to a Prisma `where` (recency via `lastOrderDate` windows). `previewSegment()` returns count + avg/total LTV + a top-8 sample + persona breakdown. `describeFilter()` renders it human-readable.
- **`lib/segment-filter.ts`** — client-safe (no Prisma) `buildSegmentFilter()` + `optionalInt()`. The key fix it encodes: **blank numeric inputs add no constraint** (they used to be silently AND-ed with a default dormancy/LTV floor, so the persona preview returned 0).
- **`lib/campaigns.ts`** — `createCampaign()` (validates + previews to size the audience, persists `PROPOSED`), `approveCampaign()` (`PROPOSED → APPROVED`), and **`fireCampaign()`** — the robust, idempotent dispatcher. Fireable from `APPROVED|SENDING`; reuses existing comms and dispatches only the still-`QUEUED` ones (no double-send); `wakeChannel()` then `sendBatchToChannel()`; flips `SENDING` **only after** acceptance. `FireResult` codes: `NOT_FOUND (404) | NOT_FIREABLE (409) | EMPTY_AUDIENCE (409) | DISPATCH_FAILED (503)`. The `503` is the cold-start/wake failure the UI turns into a friendly "Fire again."
- **`lib/channel.ts`** — `wakeChannel()` polls the channel `/health` for up to `CHANNEL_WAKE_MAX_WAIT_MS` (~50s — Render free-tier cold start), `sendBatchToChannel()` POSTs the batch with a timeout + retries; URL normalized; warns if `CHANNEL_SERVICE_URL` is localhost in prod (the bug that once caused a silent 404 against the wrong host).
- **`lib/funnel.ts` / `funnel-math.ts`** — `computeCampaignFunnel(campaignId)` groups comms by status and builds the live funnel; `funnel-math.ts` is the pure cumulative math (each stage counts comms at-or-beyond it; FAILED counts as sent-but-not-delivered) + safe rate helpers (unit-tested, `funnel-math.test.ts`).
- **`lib/render.ts → renderMessage(template, {name, persona, offer})`** — substitutes `{name}`/`{persona}`/`{offer}`, blanks unknowns, collapses whitespace. Used at fire time to personalize each communication.
- **`lib/display.ts`** — label + color maps for personas/channels/statuses (one source of truth for UI text). **`lib/utils.ts`** — `cn` (clsx+tailwind-merge), `inr` (₹ Indian grouping), `relativeDays`, `pct`. **`lib/prisma.ts`** — the singleton client.

---

## 8. The two AI features — learnings + recommendation, and opportunities

### 8.1 Learning loop — `lib/learnings.ts` (pure) + `lib/learnings-data.ts` (DB)
- **`computeLearnings(channelStats, campaignsByChannel, personaSignal, nowIso)`** shapes per-channel funnel stats into `CampaignLearnings { hasData, headline, perChannel[], bestChannel, worstChannel, topPersonaChannel, generatedAt }`. A channel is **low-confidence** until it has `≥ MIN_CONFIDENT_CAMPAIGNS (2)` *and* `≥ MIN_CONFIDENT_SENT (30)` sends; a persona×channel signal is surfaced only past `PERSONA_MIN_SENT (20)`. The headline phrases thin data as "early signal," never a hard claim.
- **`recommendChannel(learnings, { persona? })`** → `{ channel: Channel|null, reason, confidence: "high"|"low"|"none", basis: "persona"|"overall"|"cold-start" }`. Cold start → `null` channel + honest "Loop will learn" reason. If a *single* persona is selected and a grounded persona×channel signal exists for it → recommend that (confidence from sample size); else the overall best channel; the reason cites the real %/₹/sample. It normalizes the persona-signal's display label back to the `Channel` enum so one-click "Use this channel" works.
- **`getCampaignLearnings()`** is the **single source of truth** behind both the agent's `get_campaign_learnings` tool and the "What Loop learned" UI panel and the `recommendChannel` advice in the manual builder — so the agent, the panel, and the builder can never show different numbers. It reuses `channelPerformance()` (so it matches `/analytics` exactly), adds per-channel campaign counts, and computes a guarded persona×channel signal.

### 8.2 Dashboard opportunities — `lib/opportunities.ts` (pure) + `lib/opportunities-data.ts` (DB)
`computeOpportunities(metrics, campaigns)` maps 5 candidate kinds (win-back dormant high-spenders, convert new to 2nd order, re-engage discount hunters, reward brand-loyal, grow high-spenders) into stateful cards. **Status is derived from real campaigns:** a campaign "acts on" an opportunity only if it's within `OPPORTUNITY_WINDOW_DAYS (14)`, isn't `PROPOSED`/`FAILED`, and targets that persona → `COMPLETED` ⇒ *addressed*, `APPROVED`/`SENDING` ⇒ *in progress*, else *open*. So after the marketer fires a win-back, that card visibly flips on reload. `selectDashboardOpportunities(all, 2)` surfaces only the **highest-value open** ones (compact strip); the `/opportunities` page shows the full history. `getOpportunities()` queries the 5 segments (`previewSegment`) + recent campaigns and shapes them.

> **Note:** the *old* `lib/agent/opportunities.ts` is a simpler, non-stateful version that's been **superseded** by `lib/opportunities.ts` and is no longer imported by the dashboard (left in place to keep `lib/agent/*` untouched).

---

## 9. Content Studio + the ImageProvider interface — `lib/content-studio/` + `lib/og-card.tsx`

Mirrors the LLM-provider pattern for images. **`types.ts`**: `ImageProvider { generate(brief): Promise<GeneratedCreative> }`, `CreativeBrief {channel, persona?, theme?, nonce?}`, `GeneratedCreative {imageUrl, source: "library"|"model", caption, altText, promptUsed}`. **`library.ts`**: `CREATIVE_LIBRARY` (6 on-brand PNGs in `public/content-studio/`, each tagged theme/persona/channels/caption) + a **pure matcher** — `scoreCreative` (theme 4 > persona 2 > channel 1), `rankCreatives`, `selectCreative` (picks the best match and **rotates the full library deterministically by `nonce`** for "Show another"; unit-tested, `library.test.ts`). **`library-provider.ts`** = the live provider; **`model-provider.ts`** = a stub that throws; **`index.ts → getImageProvider()`** switches on `IMAGE_PROVIDER` (default `library`).

The UI (`components/content-studio.tsx`, on `/studio` and embedded in `/campaigns/new`) is **chip-driven** (tap audience + channel — no typing required) with two tabs: **Generate Text** (posts to `/api/studio/text`, which calls **`getProvider().runTurn`** — the real LLM — to write on-brand copy from the instruction + channel + audience) and **Generate Image** (posts to `/api/studio/generate` → `LibraryImageProvider`, with a **prominent honesty note** that a live image model isn't connected and images come from the curated library). `og-card.tsx` is the shared `next/og` generator for the OG/Twitter link-preview card.

---

## 10. The UI — pages, components, showcase/discovery

**Pages (`app/`):** `/` dashboard (KPIs + opportunities strip + persona distribution + delivery-activity heatmap), `/customers` (+ `[id]`) with client pagination, `/campaigns` (+ `/new` builder, `/[id]` detail with the live funnel + reasoning + re-openable Activity Trace), `/analytics` (charts via `analytics-view.tsx`), `/loop` (agent chat), `/studio` (Content Studio), `/opportunities` (full history). Plus `opengraph-image.tsx` + `twitter-image.tsx` (branded link previews) and `icon.png` (favicon).

**API routes (`app/api/`):** `agent` (SSE), `campaigns` (POST create), `campaigns/[id]/{approve,fire,funnel,summary}`, `receipts` (the idempotent ingest), `segments/preview`, `insights`, `learnings`, `opportunities`, `studio/{generate,text}`, `stress`.

**Key components:** `chat-panel` + `agent-trace` (the live agent feed) + `proposal-card`; `campaign-funnel` (live, Realtime/poll); `learnings-panel`; `channel-recommendation`; `content-studio` + `CreativeThumb`; `opportunity-card`; `customers-table` + `pagination`; `campaigns-list` + `date-range-filter`; `sidebar` (+ `LogoMark`); `channel-wake-notice` + the "Fire again" prompt in `campaign-actions`. **Discovery layer:** `capability-hero` (first-load pillars), `guided-tour` (5-step), `page-hint` (session-scoped per-page tips), `welcome-toast` (one-time nudge), `floating-loop` (the launcher with a first-time pulse). The whole app shares **one violet palette** + a lavender radial background (`ui/app-background.tsx`) + a re-themed purple `ui/spotlight-card.tsx` (used sparingly) + a violet `ui/git-hub-calendar.tsx` (real delivery activity).

> **Excluded file:** `components/ui/calendar.tsx` (a pasted geist-style date picker) is **excluded from build** (`tsconfig.json` + `eslint.config.mjs`) — it needs sibling deps that weren't supplied and has type errors. The date-range filter is delivered with the app's own primitives instead. Don't reference it as live.

---

## 11. Tradeoffs & what's stubbed (be honest)

| Area | What's real | What's simulated/stubbed | At scale |
|---|---|---|---|
| Delivery | queue/worker, out-of-order events, idempotent receipts, retries, dead-letter, reducer | the *outcomes* (channel-differentiated probabilities); no real provider | BullMQ/Redis or SQS + durable DLQ; real provider webhooks |
| Images | `ImageProvider` interface, library matcher, honest UI labelling | a curated PNG library, not live generation; `ModelImageProvider` throws | real image model behind the same interface |
| LLM | provider-agnostic interface; OpenAI live; Gemini live | Anthropic is a typed stub; `draft_message` tool is deterministic | implement the remaining adapters |
| Attribution | last-touch within a 7-day window, attributed-vs-organic rollups | single touch credited fully; no multi-touch/de-dup | multi-touch attribution |
| Persistence | Postgres for all CRM data; append-only event log | channel-service queue/metrics/DLQ are in-memory (lost on restart) | durable queue + metrics store |
| Auth | — | none (single marketer, by scope) | auth + multi-tenant |

---

## 12. Tests, config, deploy

**Tests (Vitest, 65):** the pure cores that must not silently break — `reducer` (out-of-order/idempotent), `funnel-math`, `learnings` (+ `recommendChannel`), `segment-filter`, the **agent loop** (mock provider), the **activity-trace** fold, `opportunities`, the content-studio **library matcher**, and the channel-service **receipt client** + **simulator**. The delivery pipeline + receipt idempotency are verified end-to-end against running services.

**Config/deploy:** CRM → Vercel (region-pinned `bom1`, next to Supabase `ap-south-1`; `vercel.json`), channel service → Render (Singapore; `render.yaml`), DB → Supabase (pooled URL at runtime with `?pgbouncer=true&connection_limit=1`; direct URL for migrations). Secrets are server-side only and never committed (only `.env.example`). The two services reference each other's URLs (`CHANNEL_SERVICE_URL` ↔ `CRM_RECEIPTS_URL`); the cold-start of Render's free tier is handled by `wakeChannel()` + idempotent re-fire + the UI "Fire again" prompt. Full steps in `DEPLOY.md`.

---

*Read alongside `PROJECT-OVERVIEW.md` (the 5-minute version) and `AI-WORKFLOW.md` (how it was built).*
