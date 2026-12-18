import type { LLMProvider } from "./types";
import { GeminiProvider } from "./gemini";
import { AnthropicProvider } from "./anthropic";
import { OpenAIProvider } from "./openai";
import { withTelemetry } from "./telemetry";
import { withCircuitBreaker, type BreakerProvider, type CircuitState } from "./circuit";

export type { LLMProvider, ChatMessage, ToolCall, ToolSpec, LLMTurn, TokenUsage, RunTurnInput } from "./types";
export { costUsd, priceFor } from "./pricing";
export { withTelemetry } from "./telemetry";
export { LLMError, errorKindOf, type LLMErrorKind } from "./errors";
export { withCircuitBreaker, type CircuitState } from "./circuit";

// One provider + breaker per PROCESS, not per module copy: Next.js bundles each route separately,
// and a circuit opened by /api/agent must also stop /api/assistant (and be visible on /ai).
const g = globalThis as unknown as { __loopwiseLLM?: { provider: LLMProvider; breaker: BreakerProvider } };

/** Build the raw (untraced) adapter for LLM_PROVIDER. Exposed for evals that wrap it themselves. */
export function createProvider(provider = (process.env.LLM_PROVIDER ?? "openai").toLowerCase()): LLMProvider {
  switch (provider) {
    case "openai":
      return new OpenAIProvider({
        name: "openai",
        baseURL: process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1",
        apiKey: process.env.OPENAI_API_KEY,
        model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
      });
    case "groq":
      return new OpenAIProvider({
        name: "groq",
        baseURL: process.env.GROQ_BASE_URL ?? "https://api.groq.com/openai/v1",
        apiKey: process.env.GROQ_API_KEY,
        model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      });
    case "gemini": {
      const key = process.env.GEMINI_API_KEY;
      if (!key) throw new Error("GEMINI_API_KEY is not set");
      return new GeminiProvider(key);
    }
    case "anthropic":
      return new AnthropicProvider();
    default:
      throw new Error(`unknown LLM_PROVIDER: ${provider}`);
  }
}

/**
 * The app-wide provider: the adapter for LLM_PROVIDER (default openai), behind a circuit breaker
 * (fail fast when the account is out of quota) and the telemetry decorator (every call traced with
 * latency, tokens and cost). The agent loop only sees
 * the neutral interface, so swapping providers is a one-env-var change.
 *
 * - openai    → real OpenAI API. The live provider (gpt-4.1-mini).
 * - groq      → same OpenAI-compatible adapter pointed at Groq.
 * - gemini    → Google adapter.
 * - anthropic → typed stub that throws.
 */
export function getProvider(): LLMProvider {
  if (!g.__loopwiseLLM) {
    // telemetry outside the breaker, so fast-failed calls still show up as (error) spans
    const breaker = withCircuitBreaker(createProvider());
    g.__loopwiseLLM = { breaker, provider: withTelemetry(breaker) };
  }
  return g.__loopwiseLLM.provider;
}

/** The live provider's circuit state (null before the first model call has built it). */
export function providerCircuit(): CircuitState | null {
  return g.__loopwiseLLM?.breaker.circuit() ?? null;
}
