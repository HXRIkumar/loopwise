import type { LLMProvider } from "./types";
import { GeminiProvider } from "./gemini";
import { AnthropicProvider } from "./anthropic";
import { OpenAIProvider } from "./openai";
import { withTelemetry } from "./telemetry";

export type { LLMProvider, ChatMessage, ToolCall, ToolSpec, LLMTurn, TokenUsage, RunTurnInput } from "./types";
export { costUsd, priceFor } from "./pricing";
export { withTelemetry } from "./telemetry";

let cached: LLMProvider | null = null;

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
 * The app-wide provider: the adapter for LLM_PROVIDER (default openai), wrapped in the telemetry
 * decorator so every model call is traced with latency, tokens and cost. The agent loop only sees
 * the neutral interface, so swapping providers is a one-env-var change.
 *
 * - openai    → real OpenAI API. The live provider (gpt-4.1-mini).
 * - groq      → same OpenAI-compatible adapter pointed at Groq.
 * - gemini    → Google adapter.
 * - anthropic → typed stub that throws.
 */
export function getProvider(): LLMProvider {
  if (!cached) cached = withTelemetry(createProvider());
  return cached;
}
