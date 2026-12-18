/**
 * A decorator that adds tracing, latency and cost to ANY LLMProvider. `getProvider()` wraps the
 * configured adapter with it, so every model call in the app (agent loop, assistant, search,
 * studio, summaries) gets one `chat <model>` span with token usage and cost, with no per-call code.
 */
import type { Span } from "@opentelemetry/api";
import type { LLMProvider, LLMTurn, RunTurnInput } from "./types";
import { costUsd } from "./pricing";
import { captureContent, cleanAttrs, inSpan, toAttr } from "@/lib/telemetry/tracing";

function recordTurn(span: Span, requestModel: string | undefined, turn: LLMTurn) {
  const usage = turn.usage;
  span.setAttributes(
    cleanAttrs({
      "gen_ai.response.model": turn.model,
      "gen_ai.response.finish_reasons": turn.stop === "tool_use" ? "tool_calls" : "stop",
      "gen_ai.usage.input_tokens": usage?.inputTokens,
      "gen_ai.usage.output_tokens": usage?.outputTokens,
      "gen_ai.usage.cache_read.input_tokens": usage?.cachedInputTokens,
      "loopwise.llm.cost_usd": turn.costUsd,
      "loopwise.llm.tool_calls": turn.toolCalls.map((c) => c.name).join(",") || undefined,
      // Langfuse reads these to render a "generation" with usage + cost
      "langfuse.observation.model.name": turn.model ?? requestModel,
      "langfuse.observation.usage_details": usage
        ? JSON.stringify({ input: usage.inputTokens, output: usage.outputTokens })
        : undefined,
      "langfuse.observation.cost_details":
        turn.costUsd !== undefined ? JSON.stringify({ total: turn.costUsd }) : undefined,
      "langfuse.observation.output": captureContent()
        ? toAttr({ text: turn.text, toolCalls: turn.toolCalls })
        : undefined,
    })
  );
}

export function withTelemetry(inner: LLMProvider): LLMProvider {
  return {
    name: inner.name,
    model: inner.model,
    async runTurn(input: RunTurnInput): Promise<LLMTurn> {
      const attrs = cleanAttrs({
        "gen_ai.operation.name": "chat",
        "gen_ai.system": inner.name,
        "gen_ai.provider.name": inner.name,
        "gen_ai.request.model": inner.model,
        "loopwise.llm.message_count": input.messages.length,
        "loopwise.llm.tool_count": input.tools.length,
        "langfuse.observation.type": "generation",
        "langfuse.observation.input": captureContent()
          ? toAttr({ system: input.system, messages: input.messages })
          : undefined,
      });
      return inSpan(`chat ${inner.model ?? inner.name}`, attrs, async (span) => {
        const startedAt = performance.now();
        const turn = await inner.runTurn(input);
        const latencyMs = Math.round(performance.now() - startedAt);
        const cost = costUsd(turn.model ?? inner.model, turn.usage);
        const out: LLMTurn = { ...turn, latencyMs, ...(cost !== null && { costUsd: cost }) };
        recordTurn(span, inner.model, out);
        return out;
      });
    },
  };
}
