# 0002 — The eval graders double as the production verifier

**Status:** accepted · 2026-12-18

## Context

Evals tell us how often the agent is wrong on a test set; users still see every individual wrong answer. The checks that make evals trustworthy (every number traced to data, estimates that follow from the data, no PII, no prompt leakage) are cheap and deterministic, so they can run on every live answer.

## Decision

Move the grounding core into `apps/crm/src/lib/agent/grounding.ts` and import it from both the graders and a **verifier in the agent loop** (`lib/agent/verify.ts`):

- unsupported numbers or an inconsistent estimate → **one** revision turn, tools disabled, naming the exact offending numbers;
- contact details → masked in code; prompt leakage → replaced in code (never sent back to the model);
- the result is streamed as a trace step, stored on the run, and shown in the UI ("Verified · 16 numbers").

## Alternatives

- *LLM self-critique on every answer* — rejected: doubles cost and latency for every run, and a model grading itself is weak evidence.
- *Block instead of revise* — rejected: one targeted revision recovers most answers; a still-failing answer is returned flagged "needs review".

## Consequences

- CI measures exactly the code that protects users.
- No added latency or cost unless an answer fails a check.
- The verifier inherits the graders' blind spots (e.g. a correct number attributed to the wrong entity — caught by a golden case and a prompt rule, not by grounding).
