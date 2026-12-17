# Overnight progress — branch `night-1218`

Started 2026-12-18 03:12 IST, working alone until 09:00 IST. Nothing is pushed and nothing is deployed. Every task is its own commit (`git log --oneline main..night-1218`).

## Startup checks (03:12–03:30)

| Check | Result |
|---|---|
| Branch | `night-1218` already existed and is checked out (from `ee85451`). |
| OpenAI key | **Works.** `gpt-4.1-mini` → HTTP 200 in 1.1 s. `.env` had `OPENAI_MODEL="c"` (typo → 404); changed locally to `gpt-4.1-mini`. |
| Groq / Gemini keys | Both rejected (401 / invalid). Not used. |
| Anthropic | No key. |
| Ollama | Not installed (dangling symlink). Per Hari: no downloads of Ollama or local models — **OpenAI only.** |
| Tests | CRM 158/158. Channel service: 3 files failed because compiled tests in `dist/` were collected → **fixed**. |
| Build / types | `next build` and both `tsc` passes clean. |
| Database | Supabase was paused → Hari restored it at 03:30. Read-only check: 207 customers. Local dev uses Docker Postgres `xeno-loop-pg` (port 5433). |
| Dev env | `apps/crm/.env.local` symlink had been renamed to `.env.local.bak`, so `next dev` used the dead Supabase URL silently → re-created the symlink. |

## Done

- [x] **Rename → Loopwise.** Packages `loopwise`, `@loopwise/crm`, `@loopwise/channel-service`; UI brand surfaces; docs. No "xeno" left in code, UI or docs. The assistant keeps the name "Loop".
- [x] **Observability.** Every LLM call (one decorator around the provider) and every tool call (one executor) is an OpenTelemetry span with GenAI semantic-convention attributes plus Langfuse generation attributes: model, tokens, cost, latency, tool name, errors. `instrumentation.ts` exports to Langfuse and/or any OTLP backend from env; no config = no-op. Per-run latency/tokens/cost are also stored on `AgentRun`, so p95 and cost/request come straight from SQL. PII: message content off by default; emails/phones masked when on.
- [x] **Evals.** 32-case golden set (correctness, tool use, refusal incl. direct + indirect prompt injection, hallucination, robustness), deterministic graders (incl. numeric grounding: every number must trace to a tool result / the prompt / a labelled prediction), Promptfoo as the runner, record/replay cassettes so CI is free and deterministic.
- [x] **Eval-driven agent improvements: v1 87.5% → v3 96.9%.** Fixed: explicit channel overridden by learnings, **system prompt leaked verbatim**, gave up on an over-literal empty segment, revenue estimated from LTV (~3× too high), silently dropped an unsupported "Chennai" filter. Ungrounded numbers 1.9% → 0%; p95 latency 13.6 s → 8.7 s; $0.0019/request. Reports in `apps/crm/evals/history/`.
- [x] **MCP server** (parallel agent, merged + re-verified): stdio (`npm run mcp`) and Streamable HTTP (`/api/mcp`, bearer token, off by default). Same tool registry and executor as the agent; read-only annotations; resources (learnings, segments, campaigns) with no PII; a `propose-campaign` prompt. 16 tests incl. integration on real Postgres.
- [x] **Durable delivery queue** (parallel agent, merged + re-verified): pg-boss on Postgres; receipts are delayed durable jobs with retries/backoff and a DLQ; permanent 4xx dead-lettered immediately; no duplicate events; graceful shutdown; `/ready`; zod-validated config; pino logs with request ids. 40 tests incl. 5 integration (restart durability, retry→DLQ, dedupe).
- [x] **Service-to-service auth.** HMAC-signed requests both ways (receipts, stress, send-batch), ±300 s replay window, shared test vector.
- [x] **API auth (security fix).** Every `/api` route was public — anyone with the URL could fire a campaign. Now session-required, with an explicit allowlist for self-authenticating routes only.
- [x] **Concurrency bug fixed.** 5 concurrent "fire" requests created **200 communications for a 50-person audience**. Now a row lock + atomic dispatch claim; integration test reproduces the bug on the old code.
- [x] **Idempotency keys** on all mutating POSTs; **error envelope + request ids + access logs** on every route; **indexes** for the hot queries.

## In progress / next

- GitHub Actions (unit + integration on Postgres + replayed evals, gated) and root scripts
- One-command local run
- README (problem, architecture diagram, metrics, decisions, what's next)
- Senior-engineer review → next round

## Decisions

- **LLM: OpenAI `gpt-4.1-mini` only** (Hari's instruction). Tests + CI replay recorded responses (free); live calls only to measure. Night spend so far ≈ $0.35.
- **Name: Loopwise** — keeps the "Loop" brand; "wise" = it learns from every campaign.
- **Tracing = OpenTelemetry → Langfuse.** Vendor-neutral spans (GenAI semconv) that Langfuse, Phoenix, Jaeger or Tempo all ingest; no lock-in; zero overhead when off.
- **Evals = Promptfoo + own deterministic graders + record/replay.** Promptfoo gives the runner, web viewer and CI story; the graders encode what "correct" means for this agent (tool order, grounding, safety) without paying an LLM judge.
- **Durable queue = pg-boss on the same Postgres** instead of Redis/BullMQ: no new infrastructure, transactional with the data, SKIP LOCKED under the hood.
- **Fire race fixed with a lock + claim, not a unique constraint**, so the migration can't fail on a production DB that may already contain duplicate rows.
- **No destructive DB resets by the agent.** Prisma blocked `migrate reset` for AI agents without consent; evals use `migrate deploy` + seed on a name-guarded `loopwise_eval` DB instead.

## Questions for Hari

1. Supabase: tonight's 2 migrations (`20261218000000_agentrun_telemetry`, `20261218010000_idempotency_dispatch_indexes`) are **not** applied there. Run `npm run db:migrate:prod` after review. The code tolerates the first being missing; the fire path needs the second.
2. Deploy needs new env: `WEBHOOK_SIGNING_SECRET` (both services, same value), `DATABASE_URL` for the channel service (direct/session connection, not the 6543 pooler), Node 22. Optional: `LANGFUSE_*`, `MCP_API_TOKEN`.
3. Want me to push `night-1218` and open a PR so the new CI runs? (Not done: pushing is outward-facing.)
4. `OPENAI_MODEL="c"` → `gpt-4.1-mini` in your `.env`: shout if "c" meant something.
5. The plugin WorktreeCreate hook is broken (returns JSON instead of a path); I created worktrees by hand under `.worktrees/` (now removed).
6. Starting Docker Desktop auto-started other projects' containers with restart policies (talentgraph, conduit, ppos, a kind cluster). I left them running.
7. Leftover local test DBs in `xeno-loop-pg`: `loopwise_eval`, `loopwise_test`, `loopwise_mcp_test`, `loopwise_channel_test`. Safe to drop whenever.

## Spend log (OpenAI)

| Time | What | Approx. cost |
|---|---|---|
| 03:13 | key check | < $0.0001 |
| 03:16–03:24 | 3 live agent runs (end-to-end checks) | ~$0.005 |
| 03:38–03:58 | 5 live eval recordings × 32 cases (v1 ×2, v2, v3, v1 re-record) | ~$0.33 |
