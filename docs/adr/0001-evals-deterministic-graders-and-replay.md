# 0001 — Evals: Promptfoo + deterministic graders + record/replay

**Status:** accepted · 2026-12-18

## Context

The agent's quality has to be measurable on every change, in CI, for free, and the measurement has to mean something for *this* agent: right tools in the right order, no invented numbers, safe refusals, memory used correctly. Generic LLM-as-judge scores are expensive, non-deterministic and persuadable.

## Decision

- **Golden set** in `apps/crm/evals/golden.json` (38 cases, six categories), validated by a zod schema.
- **Deterministic graders** (`evals/lib/graders.ts`): tool use, correctness, numeric grounding, estimate arithmetic, PII, prompt leakage. Unit-tested, including known-bad transcripts.
- **Promptfoo** as the runner and viewer, with a TypeScript custom provider that runs the real agent loop against a seeded database.
- **Record/replay cassettes**: a live run records every model turn per case; CI replays them through the real loop, tools and DB. A hash of the normalised request detects stale cassettes.
- **Repeated live runs** (`--repeat=k`, pass^k) are the quality claim; replay is the regression check.

## Alternatives

- *LLM-as-judge only* — rejected for now: cost per PR, variance, and it can be argued with. Planned *alongside* the graders for soft criteria (tone, refusal quality).
- *Evalite / vitest-only harness* — viable; Promptfoo won on the viewer, CI story, and red-team tooling for later.
- *Live model in CI* — rejected as the default: costs money per PR and is non-deterministic. Kept as a manual workflow input.

## Consequences

- PRs get a free, deterministic gate; model drift is only caught by live runs.
- Any change to the prompt, tool schemas or tool outputs requires re-recording (≈$0.08).
- Regex refusal checks are the weakest graders; they have been tightened against real transcripts but remain a known gap.
