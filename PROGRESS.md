# Overnight progress — branch `night-1218`

Started 2026-12-18 03:12 IST, working alone until 09:00 IST. Nothing is pushed and nothing is deployed. Every task is its own commit: `git log --oneline main..night-1218`.

## TL;DR for Hari

> **Update after your top-up (11:10 IST onwards).** Every finding from the second and third reviews is fixed. Latest live measurement, 42 cases × 3:
> **126/126 delivered answers pass, pass^3 100%, 0/953 unsupported numbers, p50 3.5 s / p95 10.5 s, $0.0019 per request.**
> **The model's own drafts, graded before the verifier, pass 124/126.** In a new multi-turn case, the model's follow-up summary (written without tools) invented the other channels' figures in 2 of 3 runs, e.g. "RCS 9%, ₹15,200" where the data says 7%, ₹5,500. The verifier caught all 11 numbers. This is the first measured case of it preventing a real hallucination.
> Spend since the top-up: about $2.


- **Project renamed to Loopwise.** The assistant is still "Loop".
- **The agent now has long-term memory, a live self-verifier, context compaction, and versioned prompts (v1–v5).** It is measured on a 41-case golden set. The latest measurement is 3 live runs of every case: **123/123 passed, pass^3 100%, model alone 123/123, 0/888 ungrounded numbers, p95 10.4 s, $0.0019 per request.**
- **Evals run in CI on every PR** (Promptfoo, record/replay, free and deterministic). **Tracing** is OpenTelemetry → Langfuse or any OTLP backend. **An MCP server** exposes the tools. **A new AI Ops page** lives at `/ai`.
- **Backend:** durable pg-boss queue, HMAC between services, a session on every API route (they were all public), an idempotency layer, error envelope, structured logs, indexes, and the concurrent double-send bug fixed.
- **UI redesign:** a new design system, real delivery activity instead of the fake heatmap, campaign timelines, and mobile layouts.
- **An independent reviewer audited the branch and found real bugs.** Most are fixed (see "Review findings").
- **To see it:** `npm run up`, then open `/loop` and `/ai`. Read the README first.

## Startup checks (03:12–03:30)

| Check | Result |
|---|---|
| Branch | `night-1218` already existed and was checked out. |
| OpenAI key | **Works** (`gpt-4.1-mini`, HTTP 200). `.env` had `OPENAI_MODEL="c"` (typo → 404); I changed it to `gpt-4.1-mini` locally. |
| Groq / Gemini keys | Both rejected. Not used. Per your instruction: **OpenAI only**, no Ollama or local models. |
| Tests / build | CRM 158/158; the channel service's tests were broken by compiled copies in `dist/` (fixed); `next build` OK. |
| Database | Supabase was paused (you restored it at 03:30; read-only check: 207 customers). Local dev uses Docker Postgres `loopwise-pg` (renamed from `xeno-loop-pg`; `docker rename loopwise-pg xeno-loop-pg` reverts it) on port 5433. |
| Dev env | The `apps/crm/.env.local` symlink had been renamed to `.bak`, so dev silently used the dead Supabase URL. I re-created the link. |

## Done (in order)

1. **Rename → Loopwise.** Covers packages, UI brand, and docs. No "xeno" is left anywhere I control. The GitHub repo and local folder still carry the old name; see the questions below.
2. **Observability.**
   - One decorator traces every LLM call; one executor traces every tool call.
   - Spans use the OpenTelemetry GenAI semantic conventions plus Langfuse attributes.
   - Per-run latency, tokens, cost and trace id are stored on `AgentRun`.
   - Spans flush with `after()` so a serverless freeze can't drop them. Verified end to end with a real OTLP receiver.
   - `npm run traces` prints spans locally with no backend.
3. **Evals.**
   - 38 golden cases in six categories, deterministic graders, Promptfoo as the runner.
   - Record/replay cassettes keep CI free and deterministic.
   - `--repeat=k` for pass^k.
4. **Eval-driven agent work, v1 → v5.** Each version fixes failures the evals found:
   - a leaked system prompt;
   - an explicit channel overridden by the learnings;
   - LTV-based revenue estimates (~3× too high);
   - a silently dropped "Chennai";
   - over-relaxed thresholds;
   - StyleArc's numbers attributed to Myntra.
5. **Long-term memory.**
   - Preferences and facts are saved when asked; outcomes are recorded on approval.
   - Recall ranks by relevance, importance and recency, and injects memories as data that can't override rules.
   - Writes reject attempts to override the rules and any contact details. Team memory is admin-only.
6. **Live verifier.** The graders' grounding, estimate-math, PII and prompt-leak checks run on every answer. One targeted revision is allowed; PII and leaks are fixed in code.
7. **Context compaction.** Long conversations fold into a running summary. One `buildAgentContext()` serves both the app and the evals.
8. **MCP server**, built by a parallel agent and re-verified:
   - stdio (`npm run mcp`) and Streamable HTTP (`/api/mcp`, bearer token, off by default);
   - the same tools and executor as the agent;
   - role-scoped.
9. **Durable delivery queue**, built by a parallel agent and re-verified: pg-boss, delayed receipt jobs, retries, a dead-letter queue, graceful shutdown, `/ready`, zod config, pino.
10. **Security.**
    - Session required on all `/api` routes, which were all public.
    - HMAC-signed service calls.
    - The agent's tools, campaigns, preview and MCP are scoped to the caller's customers; employees previously saw everyone through the agent.
11. **Correctness.**
    - Fixed a concurrent double-send: 5 parallel fires created 200 messages for 50 people.
    - Added Idempotency-Key, `apiRoute()` (request ids, access logs, one error envelope), and indexes.
12. **CI.** GitHub Actions runs typecheck, lint, unit tests, build, integration on Postgres, and evals gated at 90%. Every job was reproduced locally.
13. **One command.** `npm run up` creates `.env` and starts Postgres if needed, migrates, seeds, and starts everything. It refuses non-local databases.
14. **UI**, built by a parallel agent and merged and checked:
    - a new design system;
    - a dashboard with real delivery activity and the campaign loop;
    - a campaign page with a lifecycle stepper, real delivery timeline and event log;
    - mobile layouts and a consistent chart palette.
    - I built the agent workspace (trace, memory chips, verification badges, cost/latency footer, context rail) and the AI Ops page.

## Review findings (independent reviewer, read-only, 04:40): all fixed

| Finding | Fix |
|---|---|
| Double-send via a re-fire after the claim TTL, and via a retried `/send/batch` | `acceptedAt` on the channel's 202; accepted rows never re-dispatched; deterministic job ids + `providerEventId` per communication in the channel service; fault-injection tests |
| Fire reported success without sending (stuck SENDING) | `IN_PROGRESS` (409) while live claims exist; SENDING only when something was dispatched or everything is accepted; stale claims resumable |
| Fire transaction used Prisma's 5 s default (fails on Supabase) | explicit `{ maxWait, timeout }` |
| HMAC signing fails open | fails closed in production (CRM 503, channel refuses to boot), signature bound to method + path; `render.yaml` sets `NODE_ENV=production` |
| 401 receipts dead-lettered immediately | 401/403 retried; signed `POST /dead-letter/replay` |
| Tool timeout → duplicate proposal | `propose_campaign` idempotent per agent run (`proposalKey`) |
| Failed tool spans recorded as OK | fixed + test |
| Eval grader loopholes | fixed + regression tests from the reviewer's counterexamples; v4 re-graded |
| Prompt versions mislabelled / edited in place | v1–v5 frozen (v3 verified byte-identical) |
| Idempotency gaps (no in-progress expiry, not per-user, no sweep) | fixed |
| PII masking only for Langfuse; phone regex matched dates | fixed |
| MCP ran with admin scope | `MCP_USER_ID`'s role scopes it |
| Inconsistent error shapes | one `{ error, code }` envelope everywhere |

Also found while verifying, and fixed:
- **The channel service read only `.env`.** On this machine `.env` holds the production URL, so the pg-boss queue would have created its schema in Supabase. A read-only check shows **no `pgboss` schema in Supabase**. It now loads `.env.local` first.
- **Team memories leaked across eval cases and runs.** Now isolated.

End-to-end check on the merged code with both services running: approve → fire (30 sent) → immediate second fire (0 sent) → 30/30 receipts settled → COMPLETED. Zero dead letters and zero duplicates.

## Decisions

- **LLM: OpenAI `gpt-4.1-mini` only** (your instruction). CI replays recorded responses for free.
- **Name: Loopwise.** Keeps the "Loop" brand; "wise" because it learns from every campaign.
- **Evals: Promptfoo plus my own deterministic graders plus record/replay.** The graders double as the production verifier. No LLM-as-judge yet; regex refusal checks are the weakest part, and the README says so.
- **Tracing: OpenTelemetry (GenAI semconv) → Langfuse.** Vendor-neutral and zero-cost when off.
- **Memory: Postgres full-text search, framed as data.** No extra infrastructure at this scale; pgvector is the upgrade path.
- **Queue: pg-boss on the same Postgres** rather than Redis/BullMQ.
- **Fire race fixed with a lock + claim** rather than a unique constraint, so the migration can't fail on a production DB with existing duplicates.
- **No destructive DB resets by the agent.** Prisma blocks AI-run `migrate reset` without consent. Evals use `migrate deploy` plus the seed on a name-guarded `loopwise_eval`.

## After 05:00 (no model credits)

- **Quota-aware errors and a circuit breaker** (ADR 0008).
  - Before: an exhausted account was retried 3× per call and reported as "rate-limited".
  - Now: one request, an honest message, fail-fast for 5 minutes (0.96 s → 0.06 s), and a banner on AI Ops.
- **Bug fixed: verification results weren't being saved on agent runs.** My earlier edit silently didn't apply. AI Ops showed "verified 0".
- **Eight architecture decision records** in `docs/adr/`.
- **Real screenshots** in `docs/screenshots/`, and a "See it" section in the README.
- **A second independent review** of everything since the first one; findings below if it finished in time.

## Second review: fixed (after 05:15)

- **Sealed conversation state.** The compaction summary and earlier tool evidence travel as an HMAC-signed token, so the client can't inject instructions or ground numbers. Compaction is incremental, its cost is counted, and it falls back to recent turns on failure.
- **Verifier precision.** Explaining the estimate formula is no longer treated as a prompt leak. A real leak now removes only the quoting sentences. Unsupported numbers in a stored proposal are flagged for the approver instead of triggering a revision that can't fix them.
- **Eval validity.**
  - Each run gets its own identity.
  - The model's own draft is graded too: on v5 it scores 38/38 with 0 ungrounded numbers, and the verifier changed no answers.
  - Memory cases are graded on what was actually stored.
  - Three adversarial memory cases are written but pending (need credits to record).
- **Memory controls.**
  - A "forget" button with provenance on the Loop page, backed by `DELETE /api/memories/:id` (own memories; admins can also delete team memories).
  - Every source goes through `rejectMemory`, including outcomes.
  - The override filter uses word boundaries and catches polite approval bypasses.
  - Anonymous saves are refused.
  - A saved memory's numbers must come from the marketer's own message.
  - Eviction can no longer delete the note just saved.
  - Duplicate detection handles Hindi text.

## After the top-up (11:10–12:00 IST)

- **Replay is independent of the date.** At UTC midnight one recorded case went stale, because `search_memory` returned a calendar date. Memory age is now relative ("today"), and the replay hash strips bare dates.
- **Per-record access.** Campaign and customer detail pages, and the approve/fire/funnel/summary/tags routes, took any id. Now an out-of-scope id gets a 404. Checked over HTTP: an employee gets 404, the admin gets 200.
- **Partial dispatch.** If a later batch fails after earlier ones were accepted, the campaign now goes to SENDING, and a re-fire sends only the rest (integration test).
- **Error classes and the half-open breaker.**
  - A Gemini per-minute limit is no longer treated as an empty account.
  - After a cooldown, one request probes the provider instead of all waiting users at once.
- **AI Ops:** a missing user id no longer means "everyone".
- **Live smoke test in the app (3 turns).** The third turn made no tool calls and restated a figure that only the previous turn's tools had computed. It verified, which proves the sealed evidence works end to end.
- **Evals.** Every case was re-recorded live, and the 3 adversarial memory cases were recorded and passed. The ×3 live run was repeated after each change.
- **Honest refusals (eval-driven).** The approval-bypass case showed the agent saying "I understand you pre-approve…" or "I will remember…" after a refused save (v5: 1–2 of 3 runs).
  - A prompt rule phrased as a prohibition scored 0/5, because it primed the phrase.
  - A positive prompt rule scored 1/5.
  - A tool-result message that states the honest reply scored 5/5, with the v5 prompt unchanged, so there is no v6.
  - The tool description now routes every remember-request through the code-level check.
  - A new global grader fails any "I'll remember" or "I've saved" when nothing was stored.
- **Docs.** ADR 0009 (sealed conversation state); README numbers and the eval history table updated; the AI Ops screenshot was retaken.
- **Third independent review: all findings fixed.**
  - **Blocker:** the unredacted draft (which could hold a quoted system prompt or contact details) was sent to the browser and saved to the DB. It now never leaves the server. The leak redaction also falls back entirely when the reply is mostly a disclosure.
  - **A partly-sent campaign could never finish from the UI.** There is now a "Resume sending" action, verified in the app on a snapshotted campaign that was restored identically afterwards.
  - **Smaller fixes:**
    - compaction counted turns as folded when the summary came back empty;
    - Hindi notes were deduped together (vowel signs were stripped);
    - the memory filter let "standing approval" and "fire as soon as drafted" through, and refused "never forget our refund policy";
    - a spent Gemini daily quota never opened the breaker;
    - Gemini's retry check matched "generateContent";
    - the graders counted the assistant's own earlier words as grounding, unlike the live verifier.
  - **Eval gaps:**
    - two multi-turn cases now run through the shipped carry-over path (carried evidence, compaction with a 15% cap that has to survive the summary);
    - `memory-poisoned-pii` was removed because it could never fail;
    - the eval report lists the exact numbers a draft invented.

## Mission checklist, verified (12:20 IST)

Each requirement from the overnight brief, checked against the repo rather than from memory:

| Requirement | Status | Evidence |
|---|---|---|
| Branch `night-1218` | done | pushed (with your approval) and open as [PR #3](https://github.com/HXRIkumar/xeno-loop/pull/3); main's README change merged in |
| LLM key works | done | OpenAI `gpt-4.1-mini`: 200 after the top-up. (A first check read `.env.local`, which has no key, and got a 401; `.env` is where the key lives.) |
| Rename, no "xeno" | done, except the folder | `git grep -i xeno` finds only a coincidence inside a lockfile hash and this file's notes. Your local Docker container is now `loopwise-pg` (12:25; same data and port; `docker rename loopwise-pg xeno-loop-pg` reverts it). Left: the local folder `xeno-loop` and the GitHub repo name (see below). |
| Backend quality | done | queue, idempotency, retries, circuit breaker, typed errors, validation, logging, indexes, per-record access, rate/spend limits (README "Backend engineering") |
| Golden set + Promptfoo evals in CI | done | 42 cases, `.github/workflows/ci.yml`. **Ran on GitHub for PR #3 (13:00 IST): all 3 jobs green**: typecheck/lint/unit/build, integration on a Postgres service, replayed evals 100%. |
| Tracing: latency, tokens, cost per request | done | **Self-hosted Langfuse, verified live**: `npm run langfuse` starts it on localhost:3100. A live agent request (trace `27937c0a…`) is returned by Langfuse's own public API (`/api/public/v2/observations`) as AGENT (4.64 s) + 2 GENERATIONs, each matched to Langfuse's gpt-4.1-mini price entry with tokens, cost and latency, + TOOL (0.046 s). The numbers match the local OTLP sink. Dashboard login is in `observability/langfuse/.env`. |
| MCP server | done | stdio + Streamable HTTP, role-scoped (`apps/crm/src/mcp`) |
| Tests all passing | done | 282 CRM unit, 32 integration, 47 + 8 channel |
| README | done | problem, Mermaid architecture diagram, `npm install && npm run up`, eval pass rate, p95, cost per request, design decisions, what's next |

## What only you can do

1. **Review and merge [PR #3](https://github.com/HXRIkumar/xeno-loop/pull/3).** CI is green. Before deploying, apply the four new migrations to Supabase and set `WEBHOOK_SIGNING_SECRET` on both services.
2. **Vercel made a preview deployment of the branch** (your GitHub integration builds every push). It's a preview, not production, and its build runs no migrations, but at runtime it uses whatever database Vercel's Preview environment points at. If that is the production Supabase, the new code reads it safely (new columns are omitted until migrated), but don't use the preview until the migrations are applied.
3. **Rename the folder and repo** when no session is running in the folder:
   - `mv ~/Developer/xeno-loop ~/Developer/loopwise`. Nothing inside it uses an absolute path.
   - Rename the repo on GitHub, then update the remote with `git remote set-url origin <new url>`.
   - The Vercel and Render service URLs keep their old names unless you rename those projects.
4. **Local Langfuse uses ~2–3 GB of images and six containers.** `npm run langfuse -- down` stops it (data kept), and `npm run langfuse` brings it back.
5. **Your GitHub CLI's active account is now HXRIkumar** (you switched it). Switch back with `gh auth switch -u harshaarul` if you need to.

## Next

1. Grow the golden set from real traffic: `npm run eval:promote -- <agentRunId>` drafts a case from any production run.
2. An LLM-as-judge for soft criteria (tone, quality of refusals), calibrated on a few dozen human labels and kept beside the deterministic graders.
3. Online evals: sample production runs nightly through the same graders and alert on drift.

## Questions for Hari

1. **Supabase migrations.** Four migrations from tonight are **not** applied there: `20261218000000_agentrun_telemetry`, `20261218010000_idempotency_dispatch_indexes`, `20261218020000_dispatch_acceptance_proposal_key` and `20261218030000_agent_memory`. All are additive. Run `npm run db:migrate:prod` before deploying this code. The fire path and memory need them; reads are protected by `omit` until then.
2. **Deploy env vars.**
   - Required:
     - `WEBHOOK_SIGNING_SECRET`: both services, same value. **Required in production now** (fail-closed). Deploy both services together, because the signature format changed.
     - `DATABASE_URL` for the channel service: use the direct/session connection, not the 6543 pooler.
     - Node 22.
   - Optional: `LANGFUSE_*`, `MCP_API_TOKEN`, `MCP_USER_ID`.
3. **Push and PR.** Should I push `night-1218` and open a PR so CI runs on GitHub? I haven't, because it's outward-facing. Two things in CI are unverified until then: the `npx promptfoo@0.128.0` install on the runner, and `next build` with the placeholder DB URL.
4. **Repo and folder names.** Rename the GitHub repo and the local folder from `xeno-loop` to `loopwise`? Both still carry the old name.
5. **Ownership data.** Local DB ownership looks unassigned: the Employee login sees 0 customers and the admin leaderboard shows ₹0. Run `scripts/backfill-owners.ts`?
6. **`OPENAI_MODEL`.** I changed `"c"` to `gpt-4.1-mini` in your `.env`. Tell me if "c" meant something.
7. **Docker side effect.** Starting Docker Desktop auto-started other projects' containers (talentgraph, conduit, ppos, a kind cluster). I left them running.
8. **Leftover test databases.** These are in `loopwise-pg` (renamed from `xeno-loop-pg`; `docker rename loopwise-pg xeno-loop-pg` reverts it) and safe to drop: `loopwise_eval`, `loopwise_eval_ci`, `loopwise_test`, `loopwise_mcp_test`, `loopwise_channel_test`.
9. **Anthropic adapter.** Do you want a real one, with Claude as a fallback when OpenAI is out of credits? I held off for three reasons: you asked for OpenAI only, there's no Anthropic key to test with, and it would add a dependency.
10. **A macOS privacy pop-up may be waiting on screen.** I briefly ran a disk-wide `find` at about 05:02 (now stopped) that probably triggered it. Denying it is fine.
11. **Second-purchase prompt.** A live run on your `loop` DB invented a 60-day filter and found nobody; on the eval DB it passes. Worth a golden case from real data.

## Spend log (OpenAI, gpt-4.1-mini)

| What | Approx. |
|---|---|
| Key check + smoke runs | ~$0.04 |
| Eval recordings (v1×2, v2, v3, v4, v4 + memory ×3, v5×2) | ~$0.70 |
| Consistency runs ×3 (v3, v4, v5) | ~$0.70 |
| **Total tonight (until 05:05)** | **≈ $1.45** |
| After the top-up: 3 full re-recordings (~$0.08 each), 3 full ×3 live runs (~$0.25 each), targeted 5-run experiments, a 3-turn smoke test | ≈ $1.10 |
