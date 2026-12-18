# 0006 — Exactly-once dispatch with a lock, a claim and an acceptance mark

**Status:** accepted · 2026-12-18

## Context

An integration test showed 5 concurrent "fire" requests creating 200 messages for a 50-person audience. A review then found two more double-send paths (a re-fire after a claim expired; a retried batch after a lost 202) and a fire that could report success without sending.

## Decision

- **CRM** (`lib/campaigns.ts`): rows are created under `SELECT … FOR UPDATE` on the campaign; dispatch is an atomic `UPDATE … SET dispatchedAt … RETURNING` claim; `acceptedAt` is set only when the channel service returns 202. Accepted rows are never re-dispatched; a never-accepted claim expires and can be resumed; a fire during a live claim returns `IN_PROGRESS` (409).
- **Channel service**: job ids and `providerEventId`s derive from the communication id, so a retried or replayed batch collapses to one lifecycle per communication.
- **Fault-injection tests**: timeout after accept, 503 then 202, a killed fire, concurrent fires.

## Alternatives

- *Unique (campaignId, customerId) constraint* — simpler, but its migration fails on a production database that already contains duplicates.
- *Outbox table* — the natural next step if more producers appear.

## Consequences

- One lifecycle per communication under concurrency, retries and lost acknowledgements.
- Dedupe at the channel depends on pg-boss retaining completed jobs (7 days); beyond that, duplicates still collapse at the CRM's UNIQUE `providerEventId`.
