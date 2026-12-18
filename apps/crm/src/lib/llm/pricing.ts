import type { TokenUsage } from "./types";

/**
 * USD per 1M tokens. Only models this app can actually be configured to use are listed; an unknown
 * model costs `null` rather than a guess, so dashboards never show invented numbers.
 * Source: provider pricing pages (OpenAI, Dec 2026). Update when you change OPENAI_MODEL.
 */
type Price = { input: number; cachedInput: number; output: number };

const PRICES: Record<string, Price> = {
  "gpt-4.1": { input: 2.0, cachedInput: 0.5, output: 8.0 },
  "gpt-4.1-mini": { input: 0.4, cachedInput: 0.1, output: 1.6 },
  "gpt-4.1-nano": { input: 0.1, cachedInput: 0.025, output: 0.4 },
  "gpt-4o-mini": { input: 0.15, cachedInput: 0.075, output: 0.6 },
  "gpt-4o": { input: 2.5, cachedInput: 1.25, output: 10.0 },
};

/** Resolve a dated snapshot ("gpt-4.1-mini-2025-04-14") to its family ("gpt-4.1-mini"). */
export function priceFor(model: string | undefined): Price | null {
  if (!model) return null;
  if (PRICES[model]) return PRICES[model];
  // longest matching prefix wins, so "gpt-4.1-mini-…" never resolves to "gpt-4.1"
  const family = Object.keys(PRICES)
    .filter((k) => model.startsWith(`${k}-`))
    .sort((a, b) => b.length - a.length)[0];
  return family ? PRICES[family] : null;
}

/** Cost of one call in USD, or null when the model is not in the table. */
export function costUsd(model: string | undefined, usage: TokenUsage | undefined): number | null {
  const p = priceFor(model);
  if (!p || !usage) return null;
  const cached = Math.min(usage.cachedInputTokens ?? 0, usage.inputTokens);
  const uncached = usage.inputTokens - cached;
  return (uncached * p.input + cached * p.cachedInput + usage.outputTokens * p.output) / 1_000_000;
}
