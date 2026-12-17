# Overnight progress — branch `night-1218`

Started 2026-12-18 03:12 IST. Working alone until 09:00 IST. Nothing is pushed to `main` and nothing is deployed.

## Startup checks (03:12–03:20)

| Check | Result |
|---|---|
| Branch | `night-1218` already existed and is checked out (from `ee85451`). All work lands here. |
| OpenAI key | **Works.** `gpt-4.1-mini` → HTTP 200 in 1.1 s. But `.env` had `OPENAI_MODEL="c"` (typo → 404 `model_not_found`). Fixed locally to `gpt-4.1-mini`. |
| Groq key | Rejected (401 invalid key). Not used. |
| Gemini key | Rejected (API key not valid). Not used. |
| Anthropic key | None in `.env`. |
| Ollama | Not installed: `/usr/local/bin/ollama` points to a removed app; no models. Per Hari: **do not download Ollama or local models. OpenAI only.** |
| Unit tests | CRM 158/158 pass. Channel service: 3 test *files* failed because `tsc` compiled tests into `dist/` and Vitest collected the CommonJS copies. **Fixed.** |
| Type check | Both apps clean. |
| Production build | `next build` passes. |
| Database | Hosted Supabase project is gone (`tenant/user ... not found`), so prod `DATABASE_URL` is dead. Local Docker Postgres `xeno-loop-pg` (port 5433) works: 200 customers. 4 migrations had never been applied locally; applied with `migrate deploy`. |
| Dev env | `apps/crm/.env.local` symlink had been renamed to `.env.local.bak`, so `next dev` silently used the dead Supabase URL and every agent tool failed. Re-created the symlink (left `.bak` untouched). |
| End-to-end | Live agent run: 4 tool calls, 5 turns, 9.1 s, RCS proposal persisted. |
| Supabase (03:30) | Hari restored the paused project. Read-only check: **207 customers, reachable (776 ms)**. All migrations up to 2026-06-15 are applied; only tonight's `20261218000000_agentrun_telemetry` is pending. I did **not** apply it (that's a deploy). Run `npm run db:migrate:prod` after reviewing. Until then the app saves agent runs without the new columns (P2022 fallback). |

## Decisions

- **Tracing = OpenTelemetry, exported to Langfuse.** Code depends only on `@opentelemetry/api` with GenAI semantic conventions, so the same spans go to Langfuse (via `LangfuseSpanProcessor`) or any OTLP backend (Arize Phoenix, Jaeger, Tempo) with env vars only. No vendor lock-in, zero overhead when unconfigured. Message content is off by default (PII); when on, emails/phones are masked before export.
- **Metrics also live in Postgres.** p95 latency and cost/request are computed from `AgentRun` with SQL, so the numbers exist even with no tracing backend.

- **LLM provider: OpenAI `gpt-4.1-mini` only** (Hari's instruction). Spend kept minimal: tests and CI replay recorded LLM responses (zero cost); live calls only to measure real numbers for the README.
- **Product name: Loopwise.** Keeps the existing "Loop" brand (the assistant stays "Loop", as in "Ask Loop") and says what is different about it: it gets wiser from every campaign's outcome.

## Done

- [x] Startup checks (above)
- [x] Channel-service test collection fixed (vitest only collects `src/**/*.test.ts`; `tsc` no longer emits tests)
- [x] Renamed to **Loopwise** (packages `loopwise`, `@loopwise/crm`, `@loopwise/channel-service`; UI brand surfaces; docs). No "xeno" left in code, UI or docs.
- [x] Tracing + metrics foundation: every LLM call (one decorator around the provider) and every tool call (one executor) is an OpenTelemetry span with GenAI semantic-convention attributes + Langfuse attributes; per-run latency/tokens/cost saved on AgentRun. Tests prove the span tree with an in-memory exporter.

## In progress

- Durable delivery queue (pg-boss) + HMAC-signed service calls + pino in the channel service — parallel agent in `.worktrees/queue` (branch `night-1218-queue`)
- MCP server (stdio + authenticated Streamable HTTP) over the shared tool registry — parallel agent in `.worktrees/mcp` (branch `night-1218-mcp`)
- Eval harness (golden set, record/replay, Promptfoo, CI) — me

## Next

- CRM API hardening: auth on /api/*, idempotency keys, typed route wrapper, error envelope, indexes
- Integration tests + GitHub Actions; README

## Questions for Hari

1. The Supabase project behind `.env` no longer exists. Do you want a new hosted DB, or keep it local-only?
2. `OPENAI_MODEL="c"` in `.env` looked like a typo; I changed it to `gpt-4.1-mini`. Shout if you meant something else.
3. The WorktreeCreate hook from a plugin is broken (returns a JSON blob instead of a path), so I create git worktrees by hand under `.worktrees/` (gitignored).
4. Starting Docker Desktop also auto-started other projects' containers that have restart policies (talentgraph, conduit, ppos, a kind cluster). I left them running.

## Spend log (OpenAI)

| Time | What | Approx. cost |
|---|---|---|
| 03:13 | key check (1 tiny request) | < $0.0001 |
| 03:16–03:17 | 2 live agent runs to verify end-to-end | < $0.01 |
