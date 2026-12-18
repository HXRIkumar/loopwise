# 0007 — Guardrails live in tools and APIs, not only in the prompt

**Status:** accepted · 2026-12-18

## Context

Prompts are probabilistic. The v1 prompt leaked itself verbatim on request; a v5 draft attributed StyleArc's numbers to a competitor. Anything that must never happen can't depend on the model following instructions.

## Decision

Enforce in code:
- sending needs a human approval (the agent's only write is a PROPOSED campaign);
- `propose_campaign` rejects an empty audience and an expected impact that doesn't follow from the learnings — before anything is stored;
- every tool input is zod-validated; tool errors are sanitised before the model sees them; every tool call has a timeout;
- data scope comes from the session (`restrictToOwnerId`) and is applied by the tools — a model-supplied `ownerId` is discarded;
- memory writes refuse rule-overrides and contact details;
- the verifier masks PII and blocks prompt leakage in code.

The prompt explains the rules; the code enforces the ones that matter.

## Consequences

- Safety properties hold even when the model misbehaves, and are unit/integration tested.
- Some rules appear twice (prompt + code) by design.
