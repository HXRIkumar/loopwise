# 0005 — Durable delivery queue on pg-boss, not Redis

**Status:** accepted · 2026-12-18

## Context

The channel service held its queue, lifecycle timers and dead letters in memory; a restart lost them.

## Decision

pg-boss on the same Postgres (its own `pgboss` schema): `send-batch` jobs, one **delayed** job per lifecycle receipt with retries + backoff, a dead-letter queue with a signed replay endpoint, graceful shutdown, `/ready`. The in-memory driver stays for unit tests and DB-less dev (`QUEUE_DRIVER`).

## Alternatives

- *BullMQ + Redis* — excellent, but a second datastore to run and back up for a workload Postgres handles easily.
- *SQS* — cloud-specific; harder to run locally and in CI.

## Consequences

- No new infrastructure; jobs are transactional with the data and visible with SQL.
- Throughput ceiling of Postgres-as-queue (far beyond this scale).
- The service must load `.env.local` before `.env`, or a dev machine's deployed `DATABASE_URL` would get the queue schema (found and fixed; verified absent in production).
