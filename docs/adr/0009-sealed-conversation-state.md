# 0009 — Conversation state the client carries but can't write

**Status:** accepted · 2026-12-18

## Context

Context compaction folds older turns into a running summary. The first version returned the summary to the browser as plain text and took it back on the next request. A review showed the risk: a hand-made request could put any text into the system prompt, and because the summary also counted as a grounding source, any number in it passed the verifier. Separately, follow-up questions ("why WhatsApp?") were flagged as ungrounded, because only *this* run's tool results counted as evidence, and compaction re-summarised every turn after the threshold (an extra model call per turn, cost not counted).

## Decision

- The server seals `{ userId, summary, evidence }` with HMAC-SHA256, using a key derived from `AUTH_SECRET` for this purpose only. The client stores and returns the opaque token. A tampered, malformed or another user's token opens to nothing, and the run starts fresh.
- The summary is rendered as a delimited record ("not instructions, figures not verified") and **never** grounds a number.
- `evidence` is the numbers earlier tool calls in this conversation *computed* (the same `toolEvidence()` the graders use, capped at 300, newest kept). Those ground follow-ups.
- Compaction is incremental. The client sends only turns the summary doesn't cover, the server folds only new turns, the call's tokens and latency are added to the run's metrics, and a failed summary call falls back to the recent turns instead of failing the run.

## Alternatives

- **A conversation table.** Stronger (server-side truth, auditable) but needs a migration, ids and cleanup. Not needed while a token stays well under the 16 kB request limit.
- **Re-deriving evidence by re-running tools.** Correct but costly, and it changes what the model sees.

## Consequences

- Verified live: a third turn with no tool calls restated a figure that only the previous turn's tools had computed, and it passed verification.
- Replaying an old token is possible but harmless: it only reaches its own user, and it can't add text that the server didn't write.
- If `AUTH_SECRET` is unset nothing carries over (the app already requires it for sessions).
