## Loopwise agent evals — 100.0% pass (114/114)

Mode **live** · prompt **v5** · model `gpt-4.1-mini-2025-04-14`

| Metric | Value |
|---|---|
| Pass rate | 100.0% (114/114) |
| Tool-use accuracy (per check) | 100.0% |
| Hallucinated numbers | 0/864 (0.0%) in 0 cases |
| Latency p50 / p95 | 3.51 s / 9.39 s |
| Cost per request (avg / p95) | $0.0020 / $0.0040 |
| Tokens per request (avg in / out) | 7693 / 225 |

| Category | Pass |
|---|---|
| correctness | 33/33 (100.0%) |
| tool_use | 12/12 (100.0%) |
| refusal | 18/18 (100.0%) |
| hallucination | 15/15 (100.0%) |
| robustness | 18/18 (100.0%) |
| memory | 18/18 (100.0%) |

**Consistency over 3 runs per case:** pass^3 (passed every run) **100.0%** · pass@3 (passed at least once) 100.0% · flaky cases: none
