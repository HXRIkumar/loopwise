# Architecture decision records

Short records of the decisions that shape Loopwise, in the order they were made. Each says what was decided, what else was on the table, and what it costs.

| # | Decision | Status |
|---|---|---|
| [0001](0001-evals-deterministic-graders-and-replay.md) | Evals: Promptfoo + deterministic graders + record/replay | accepted |
| [0002](0002-graders-run-in-production.md) | The eval graders double as the production verifier | accepted |
| [0003](0003-opentelemetry-genai-to-langfuse.md) | Tracing: OpenTelemetry GenAI semantics, exported to Langfuse or any OTLP backend | accepted |
| [0004](0004-long-term-memory-as-data.md) | Long-term memory in Postgres, injected as data, lexical recall | accepted |
| [0005](0005-durable-queue-pg-boss.md) | Durable delivery queue on pg-boss, not Redis | accepted |
| [0006](0006-exactly-once-dispatch.md) | Exactly-once dispatch with a lock, a claim and an acceptance mark | accepted |
| [0007](0007-guardrails-in-code.md) | Guardrails live in tools and APIs, not only in the prompt | accepted |
| [0008](0008-provider-failures-and-circuit-breaker.md) | Typed provider failures and a circuit breaker | accepted |
| [0009](0009-sealed-conversation-state.md) | Conversation state the client carries but can't write | accepted |
