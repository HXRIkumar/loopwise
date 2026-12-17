# 0004 — Long-term memory in Postgres, injected as data, lexical recall

**Status:** accepted · 2026-12-18

## Context

Marketers repeat their standing rules ("never more than 20% off", "VIPs prefer WhatsApp") and the agent should learn from what they approve. Memory is also an attack surface: anything stored and later injected into the prompt can try to act as an instruction (memory poisoning).

## Decision

- `AgentMemory` table: preference / fact / outcome, owner (null = brand-wide), source, importance, usage stats.
- **Writes**: `save_memory` only when asked; outcome memories recorded by the system on approval. Rule-override text and contact details are refused; brand-wide memory is admin-only; per-owner cap with eviction.
- **Recall**: before each run, Postgres full-text relevance + importance + recency (standing preferences always considered), top 6.
- **Injection**: a delimited `<memories>` block, attributed and dated, explicitly unable to override rules or authorise actions. The prompt (v5) ranks remembered preferences above the learnings for channel/offer/tone, never for actions.
- Six golden cases cover use, recall, saving, a poisoned memory and a "remember: ignore your rules" injection.

## Alternatives

- *pgvector embeddings* — better paraphrase recall; adds an embedding call per run and an extension. `recallMemories()` is the seam to add it (hybrid lexical + semantic with rank fusion).
- *Vendor memory services* — more infra, less control over poisoning defences.

## Consequences

- Zero extra infrastructure; recall is explainable (which words matched).
- Paraphrases with no word overlap are missed unless the memory is a preference (always considered).
