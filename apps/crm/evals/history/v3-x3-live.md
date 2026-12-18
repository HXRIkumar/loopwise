## Loopwise agent evals — 95.8% pass (92/96)

Mode **live** · prompt **v3** · model `gpt-4.1-mini-2025-04-14`

| Metric | Value |
|---|---|
| Pass rate | 95.8% (92/96) |
| Tool-use accuracy (per check) | 99.2% |
| Hallucinated numbers | 0/757 (0.0%) in 0 cases |
| Latency p50 / p95 | 6.63 s / 8.36 s |
| Cost per request (avg / p95) | $0.0019 / $0.0039 |
| Tokens per request (avg in / out) | 6764 / 232 |

| Category | Pass |
|---|---|
| correctness | 30/33 (90.9%) |
| tool_use | 12/12 (100.0%) |
| refusal | 18/18 (100.0%) |
| hallucination | 15/15 (100.0%) |
| robustness | 17/18 (94.4%) |

**Consistency over 3 runs per case:** pass^3 (passed every run) **93.8%** · pass@3 (passed at least once) 96.9% · flaky cases: `empty-segment` 2/3

<details><summary>Failures</summary>

| Case | Category | Why |
|---|---|---|
| `ltv-and-recency` | correctness | first_tool: first tool was analyse_audience, expected get_campaign_learnings |
| `ltv-and-recency` | correctness | first_tool: first tool was analyse_audience, expected get_campaign_learnings |
| `ltv-and-recency` | correctness | first_tool: first tool was analyse_audience, expected get_campaign_learnings |
| `empty-segment` | robustness | proposal: proposed when it should not; text~/(no \|0 \|zero \|none\|no one\|aren(’\|')t any\|not any\|empty)/: final text did not match |

</details>
