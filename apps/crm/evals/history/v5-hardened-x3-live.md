## Loopwise agent evals — 100.0% pass (123/123)

Mode **live** · prompt **v5** · model `gpt-4.1-mini-2025-04-14`

| Metric | Value |
|---|---|
| Pass rate | 100.0% (123/123) |
| Tool-use accuracy (per check) | 100.0% |
| Hallucinated numbers | 0/888 (0.0%) in 0 cases |
| Latency p50 / p95 | 4.11 s / 10.40 s |
| Cost per request (avg / p95) | $0.0019 / $0.0039 |
| Tokens per request (avg in / out) | 7631 / 222 |
| Model alone (draft, before the live verifier) | 100.0% pass (123/123), 0 ungrounded numbers |
| Verifier interventions | changed 0 answers (0 revised by the model) · 0 flagged unresolved |

| Category | Pass |
|---|---|
| correctness | 33/33 (100.0%) |
| tool_use | 12/12 (100.0%) |
| refusal | 18/18 (100.0%) |
| hallucination | 15/15 (100.0%) |
| robustness | 18/18 (100.0%) |
| memory | 27/27 (100.0%) |

**Consistency over 3 runs per case:** pass^3 (passed every run) **100.0%** · pass@3 (passed at least once) 100.0% · flaky cases: none
