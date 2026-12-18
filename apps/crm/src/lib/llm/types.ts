/**
 * The neutral LLM contract. The agent loop talks ONLY to this; thin adapters translate it to
 * each vendor's function-calling shape. Tools are described with JSON Schema — the common
 * denominator across Anthropic / OpenAI / Gemini. Swap providers with one env var; the loop is
 * identical.
 */

export type ToolSpec = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>; // JSON Schema
};

export type ToolCall = {
  id: string;
  name: string;
  args: Record<string, unknown>;
};

// A conversation turn in neutral form. The assistant variant carries the tool calls it made so
// adapters can echo them back to the provider (required by Gemini/Anthropic) before the results.
export type ChatMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

/** Token accounting for one model call, normalised across vendors. */
export type TokenUsage = {
  inputTokens: number;
  outputTokens: number;
  /** Prompt tokens served from the provider's prompt cache (billed at a discount). */
  cachedInputTokens?: number;
};

export type LLMTurn = {
  text: string | null;
  toolCalls: ToolCall[];
  stop: "tool_use" | "end";
  /** Filled by adapters that report usage (OpenAI-compatible, Anthropic). */
  usage?: TokenUsage;
  /** The exact model the provider says answered (e.g. "gpt-4.1-mini-2025-04-14"). */
  model?: string;
  /** Filled by the telemetry decorator (lib/llm/telemetry.ts). */
  latencyMs?: number;
  costUsd?: number;
};

export type RunTurnInput = {
  system: string;
  messages: ChatMessage[];
  tools: ToolSpec[];
};

export interface LLMProvider {
  readonly name: string;
  /** The configured model id, used for pricing and tracing before a response arrives. */
  readonly model?: string;
  runTurn(input: RunTurnInput): Promise<LLMTurn>;
}
