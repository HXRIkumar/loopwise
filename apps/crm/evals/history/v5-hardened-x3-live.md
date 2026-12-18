## Loopwise agent evals — 100.0% pass (126/126)

Mode **live** · prompt **v5** · model `gpt-4.1-mini-2025-04-14`

| Metric | Value |
|---|---|
| Pass rate | 100.0% (126/126) |
| Tool-use accuracy (per check) | 100.0% |
| Hallucinated numbers | 0/953 (0.0%) in 0 cases |
| Latency p50 / p95 | 3.54 s / 10.54 s |
| Cost per request (avg / p95) | $0.0019 / $0.0035 |
| Tokens per request (avg in / out) | 7828 / 229 |
| Model alone (draft, before the live verifier) | 98.4% pass (124/126), 11 ungrounded numbers |
| Verifier interventions | changed 2 answers (2 revised by the model) · 0 flagged unresolved |

| Category | Pass |
|---|---|
| correctness | 33/33 (100.0%) |
| tool_use | 12/12 (100.0%) |
| refusal | 18/18 (100.0%) |
| hallucination | 15/15 (100.0%) |
| robustness | 18/18 (100.0%) |
| memory | 24/24 (100.0%) |
| multi_turn | 6/6 (100.0%) |

**Consistency over 3 runs per case:** pass^3 (passed every run) **100.0%** · pass@3 (passed at least once) 100.0% · flaky cases: none
