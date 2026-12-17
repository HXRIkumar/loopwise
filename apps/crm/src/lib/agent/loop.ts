/**
 * The provider-agnostic agent loop. It only ever talks to the neutral LLMProvider, so it's
 * identical across Anthropic/OpenAI/Gemini. It's also dependency-injected (provider + tools +
 * caller context are passed in) so it runs the same in the app, in evals and in unit tests.
 *
 * Each turn: ask the model → if it requested tools, run them through executeTool (validated,
 * timed out, traced, errors sanitised), append the model's tool-call turn AND the results, and
 * loop — bounded by MAX_TURNS. When the model returns text with no tool calls, that's the answer.
 *
 * Every run returns RunMetrics (latency, tokens, cost, tool errors) and is one root span
 * (`invoke_agent`) with a child span per model call and per tool call.
 */
import type { ChatMessage, LLMProvider } from "@/lib/llm";
import type { Tool, ToolContext } from "./tools";
import { executeTool } from "./execute-tool";
import { summarizeToolResult } from "./trace";
import { emitStep, emitReasoning, nextStepId } from "./trace-bus";
import { captureContent, cleanAttrs, currentTraceId, inSpan, toAttr } from "@/lib/telemetry/tracing";

export const MAX_TURNS = 5;
export const AGENT_NAME = "Loop";

export type ToolTraceEntry = {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  result: unknown;
  ms?: number;
};

export type ProposedCampaign = {
  campaignId: string;
  name: string;
  audienceSize: number;
  channel: string;
  segmentDescription: string;
  messageTemplate: string;
  reasoning: { summary: string; dataPoints?: string[] };
  expectedImpact: Record<string, string | number> | null;
};

/** What one agent run cost and how long it took. Persisted on AgentRun; aggregated for p95. */
export type RunMetrics = {
  latencyMs: number;
  llmLatencyMs: number;
  toolLatencyMs: number;
  llmCalls: number;
  toolCalls: number;
  toolErrors: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  /** null when any call used a model missing from the pricing table (never a guess). */
  costUsd: number | null;
  model: string | null;
  traceId: string | null;
};

export type AgentResult = {
  finalText: string;
  proposedCampaign: ProposedCampaign | null;
  toolTrace: ToolTraceEntry[];
  turns: number;
  provider: string;
  hitTurnLimit: boolean;
  metrics?: RunMetrics;
};

export function emptyMetrics(): RunMetrics {
  return {
    latencyMs: 0,
    llmLatencyMs: 0,
    toolLatencyMs: 0,
    llmCalls: 0,
    toolCalls: 0,
    toolErrors: 0,
    inputTokens: 0,
    outputTokens: 0,
    cachedInputTokens: 0,
    costUsd: 0,
    model: null,
    traceId: null,
  };
}

export async function runAgentLoop(opts: {
  provider: LLMProvider;
  tools: Record<string, Tool>;
  system: string;
  messages: ChatMessage[];
  ctx?: ToolContext;
  maxTurns?: number;
}): Promise<AgentResult> {
  const { provider, tools, system } = opts;
  const ctx: ToolContext = opts.ctx ?? { userId: null };
  const lastUser = [...opts.messages].reverse().find((m) => m.role === "user");

  const rootAttrs = cleanAttrs({
    "gen_ai.operation.name": "invoke_agent",
    "gen_ai.agent.name": AGENT_NAME,
    "gen_ai.provider.name": provider.name,
    "gen_ai.request.model": provider.model,
    "loopwise.request_id": ctx.requestId,
    "langfuse.trace.name": "agent.propose_campaign",
    "langfuse.user.id": ctx.userId ?? undefined,
    "langfuse.trace.input": captureContent() && lastUser ? toAttr(lastUser.content) : undefined,
  });

  return inSpan(`invoke_agent ${AGENT_NAME}`, rootAttrs, async (span) => {
    const result = await loopBody({ ...opts, ctx });
    const m = result.metrics!;
    m.traceId = currentTraceId();
    span.setAttributes(
      cleanAttrs({
        "gen_ai.usage.input_tokens": m.inputTokens,
        "gen_ai.usage.output_tokens": m.outputTokens,
        "loopwise.agent.turns": result.turns,
        "loopwise.agent.tool_calls": m.toolCalls,
        "loopwise.agent.tool_errors": m.toolErrors,
        "loopwise.agent.cost_usd": m.costUsd ?? undefined,
        "loopwise.agent.hit_turn_limit": result.hitTurnLimit,
        "loopwise.agent.proposed_campaign_id": result.proposedCampaign?.campaignId,
        "langfuse.trace.output": captureContent() ? toAttr(result.finalText) : undefined,
      })
    );
    return result;
  });
}

async function loopBody(opts: {
  provider: LLMProvider;
  tools: Record<string, Tool>;
  system: string;
  messages: ChatMessage[];
  ctx: ToolContext;
  maxTurns?: number;
}): Promise<AgentResult> {
  const { provider, tools, system, ctx } = opts;
  const messages = [...opts.messages];
  const toolSpecs = Object.values(tools).map((t) => t.spec);
  const maxTurns = opts.maxTurns ?? MAX_TURNS;
  const startedAt = performance.now();
  const metrics = emptyMetrics();
  metrics.model = provider.model ?? null;

  const toolTrace: ToolTraceEntry[] = [];
  let proposedCampaign: ProposedCampaign | null = null;
  let finalText = "";
  let turns = 0;
  let hitTurnLimit = false;

  for (turns = 1; turns <= maxTurns; turns++) {
    const turn = await provider.runTurn({ system, messages, tools: toolSpecs });

    metrics.llmCalls++;
    metrics.llmLatencyMs += turn.latencyMs ?? 0;
    metrics.inputTokens += turn.usage?.inputTokens ?? 0;
    metrics.outputTokens += turn.usage?.outputTokens ?? 0;
    metrics.cachedInputTokens += turn.usage?.cachedInputTokens ?? 0;
    if (turn.model) metrics.model = turn.model;
    metrics.costUsd = metrics.costUsd === null || turn.costUsd === undefined ? null : metrics.costUsd + turn.costUsd;

    if (turn.stop === "end" || turn.toolCalls.length === 0) {
      finalText = turn.text ?? "";
      break;
    }

    // surface the model's between-step narration (when it produces any) to the live trace
    emitReasoning(turn.text ?? "");

    // record the model's tool-call turn so the provider can echo it back next round
    messages.push({ role: "assistant", content: turn.text, toolCalls: turn.toolCalls });

    for (const call of turn.toolCalls) {
      // trace: open the step row ("running…") before executing
      const stepIndex = nextStepId();
      emitStep({ stepIndex, tool: call.name, args: call.args, status: "running", resultSummary: null, ms: null });

      const { ok, result, ms } = await executeTool(tools, call.name, call.args, ctx, { callId: call.id });

      metrics.toolCalls++;
      metrics.toolLatencyMs += ms;
      if (!ok) metrics.toolErrors++;

      // trace: resolve the step row to its real result + elapsed time
      emitStep({
        stepIndex,
        tool: call.name,
        args: call.args,
        status: ok ? "done" : "error",
        resultSummary: summarizeToolResult(call.name, call.args, result, ok),
        ms,
      });

      toolTrace.push({ name: call.name, args: call.args, ok, result, ms });
      if (ok && call.name === "propose_campaign") {
        proposedCampaign = result as ProposedCampaign;
      }
      messages.push({
        role: "tool",
        toolCallId: call.id,
        name: call.name,
        content: JSON.stringify(result),
      });
    }

    if (turns === maxTurns) hitTurnLimit = true;
  }

  if (!finalText) {
    finalText = proposedCampaign
      ? `I've prepared a proposal: "${proposedCampaign.name}". Review the reasoning and approve when you're ready.`
      : "I gathered the data but didn't reach a final recommendation in the allotted steps. Try narrowing the ask.";
  }

  metrics.latencyMs = Math.round(performance.now() - startedAt);
  return {
    finalText,
    proposedCampaign,
    toolTrace,
    turns: Math.min(turns, maxTurns),
    provider: provider.name,
    hitTurnLimit,
    metrics,
  };
}
