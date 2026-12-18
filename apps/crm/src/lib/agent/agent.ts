import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { errorKindOf, getProvider, type LLMErrorKind, type LLMProvider } from "@/lib/llm";
import { logger } from "@/lib/logger";
import { TOOLS, type ToolContext } from "./tools";
import { runAgentLoop, emptyMetrics, addUsage, type AgentResult, type RunMetrics } from "./loop";
import { applyTraceEvent, type AgentEvent, type AgentTrace } from "./trace";
import { withTrace } from "./trace-bus";
import { SYSTEM_PROMPT, PROMPT_VERSION } from "./prompts";
import { publicVerification } from "./verify";
import { buildAgentContext, type HistoryTurn } from "./context";
import { EMPTY_STATE, mergeEvidence, openState, sealState } from "./conversation-state";
import { toolEvidence } from "./grounding";
import type { RecalledMemory } from "@/lib/memory/memory";

export { SYSTEM_PROMPT, PROMPT_VERSION } from "./prompts";

export type RunStatus = "ok" | "degraded" | "turn_limit";

const ELSEWHERE = "Everything else in Loopwise still works: you can build and fire campaigns manually from the Campaigns tab.";

/** What the marketer reads when the model can't be reached — specific, honest, actionable. */
const DEGRADED_MESSAGE: Record<LLMErrorKind, string> = {
  quota_exhausted: `I can't think right now: the AI model's account is out of usage credits, so I'm pausing calls until an admin tops it up. ${ELSEWHERE}`,
  auth: `I can't reach the AI model: it rejected Loopwise's API key. An admin needs to update it. ${ELSEWHERE}`,
  rate_limited: `The AI model is busy (rate-limited) right now. Try again in a minute. ${ELSEWHERE}`,
  unavailable: `I hit an error reaching the AI model. Please try again in a moment. ${ELSEWHERE}`,
  bad_request: `Something in that request tripped up the AI model. Try rephrasing it. ${ELSEWHERE}`,
};

function telemetryColumns(m: RunMetrics | undefined, status: RunStatus, userId: string | null) {
  return {
    userId,
    status,
    model: m?.model ?? null,
    latencyMs: m?.latencyMs ?? null,
    llmLatencyMs: m?.llmLatencyMs ?? null,
    toolCalls: m?.toolCalls ?? null,
    toolErrors: m?.toolErrors ?? null,
    inputTokens: m?.inputTokens ?? null,
    outputTokens: m?.outputTokens ?? null,
    costUsd: m?.costUsd ?? null,
    traceId: m?.traceId ?? null,
  };
}

/** Persist the run (incl. the full ordered trace + metrics + proposed campaign link) — returns the run id. */
async function persistAgentRun(
  prompt: string,
  result: AgentResult,
  trace: AgentTrace,
  status: RunStatus,
  ctx: ToolContext
): Promise<string | null> {
  const base = {
    prompt,
    provider: result.provider,
    campaignId: result.proposedCampaign?.campaignId ?? null,
    decisionJson: {
      finalText: result.finalText,
      proposedCampaignId: result.proposedCampaign?.campaignId ?? null,
    },
    reasoningJson: {
      toolTrace: result.toolTrace.map((t) => ({ name: t.name, ok: t.ok, ms: t.ms ?? null })),
      proposal: result.proposedCampaign?.reasoning ?? null,
      turns: result.turns,
      promptVersion: PROMPT_VERSION,
      verification: publicVerification(result.verification) ?? null,
      // kept in JSON too, so metrics survive on a DB that hasn't run the telemetry migration yet
      metrics: result.metrics ?? null,
    } as unknown as Prisma.InputJsonValue,
    traceJson: trace as unknown as Prisma.InputJsonValue,
  };
  try {
    const run = await prisma.agentRun.create({
      data: { ...base, ...telemetryColumns(result.metrics, status, ctx.userId) },
      select: { id: true },
    });
    return run.id;
  } catch (err) {
    // P2022 = column missing: the telemetry migration isn't applied on this DB yet. Save the run
    // without the new columns rather than losing it.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2022") {
      try {
        const run = await prisma.agentRun.create({ data: base, select: { id: true } });
        logger.warn({ requestId: ctx.requestId }, "AgentRun telemetry columns missing; run saved without them (apply migrations)");
        return run.id;
      } catch (retryErr) {
        err = retryErr;
      }
    }
    // logging an agent run must never break the response
    logger.warn({ err, requestId: ctx.requestId }, "could not persist agent run");
    return null;
  }
}

export type RunAgentResponse = AgentResult & {
  error?: string;
  runId?: string | null;
  requestId: string;
  /** long-term memories recalled into this run's context */
  memories?: Pick<RecalledMemory, "kind" | "content" | "source">[];
  /** sealed conversation state (summary + earlier evidence); the client sends it back next time */
  state?: string | null;
  /** how many of the history turns sent are now in the summary (the client stops sending them) */
  foldedTurns?: number;
};

/**
 * Entry point used by the API route. Wires the live provider + tools; degrades gracefully.
 * Runs inside `withTrace` so the loop + adapters stream step/reasoning/retry events; `opts.emit`
 * forwards them live (SSE) while we ALSO fold them into the ordered trace we persist + return.
 *
 * `ctx` says who is asking (the route reads the session); `provider` lets evals inject a
 * recording/replaying provider instead of the live one.
 */
export async function runAgent(
  input: { prompt: string; history?: HistoryTurn[]; state?: string | null },
  opts?: { emit?: (e: AgentEvent) => void; ctx?: Partial<ToolContext>; provider?: LLMProvider }
): Promise<RunAgentResponse> {
  const ctx: ToolContext = {
    userId: opts?.ctx?.userId ?? null,
    restrictToOwnerId: opts?.ctx?.restrictToOwnerId ?? null,
    canWriteTeamMemory: opts?.ctx?.canWriteTeamMemory ?? false,
    requestId: opts?.ctx?.requestId ?? randomUUID(),
  };
  const log = logger.child({ requestId: ctx.requestId, userId: ctx.userId });
  let providerName = "unknown";
  let memories: RecalledMemory[] = [];
  let trace: AgentTrace = [];
  // a token that's tampered, malformed or someone else's opens to nothing: start the context fresh
  const prior = openState(input.state, ctx.userId);
  if (input.state && !prior) log.warn("conversation state rejected; starting fresh");
  const state = prior ?? { ...EMPTY_STATE, userId: ctx.userId };
  let summary = state.summary;
  let foldedTurns = 0;
  const emit = (e: AgentEvent) => {
    trace = applyTraceEvent(trace, e);
    opts?.emit?.(e);
  };

  try {
    const result = await withTrace(emit, async () => {
      const provider = opts?.provider ?? getProvider();
      providerName = provider.name;
      const t0 = performance.now();
      const context = await buildAgentContext({ prompt: input.prompt, history: input.history, state, ctx, provider });
      const contextMs = Math.round(performance.now() - t0);
      memories = context.memories;
      summary = context.summary;
      foldedTurns = context.foldedTurns;
      const run = await runAgentLoop({
        provider,
        tools: TOOLS,
        system: context.system,
        instructions: SYSTEM_PROMPT,
        messages: context.messages,
        groundingContext: context.groundingContext,
        ctx,
      });
      // what it took to build the context (recall, and a compaction call if one ran) is part of the run
      if (run.metrics) {
        run.metrics.latencyMs += contextMs;
        if (context.compaction) addUsage(run.metrics, context.compaction);
      }
      return run;
    });
    const status: RunStatus = result.hitTurnLimit && !result.proposedCampaign ? "turn_limit" : "ok";
    const runId = await persistAgentRun(input.prompt, result, trace, status, ctx);
    log.info(
      {
        runId,
        status,
        turns: result.turns,
        proposedCampaignId: result.proposedCampaign?.campaignId ?? null,
        ...result.metrics,
      },
      "agent run finished"
    );
    return {
      ...result,
      // the unredacted draft stays in this process (evals read it from runAgentLoop directly)
      verification: publicVerification(result.verification),
      runId,
      requestId: ctx.requestId!,
      memories: memories.map((m) => ({ kind: m.kind, content: m.content, source: m.source })),
      state: sealState({ v: 1, userId: ctx.userId, summary, evidence: mergeEvidence(state.evidence, toolEvidence(result.toolTrace)) }),
      foldedTurns,
    };
  } catch (e) {
    const kind = errorKindOf(e);
    log.error({ err: e, provider: providerName, kind }, "agent run degraded: model unreachable");
    const degraded: AgentResult = {
      finalText: DEGRADED_MESSAGE[kind],
      proposedCampaign: null,
      toolTrace: [],
      turns: 0,
      provider: providerName,
      hitTurnLimit: false,
      metrics: emptyMetrics(),
    };
    const runId = await persistAgentRun(input.prompt, degraded, trace, "degraded", ctx);
    // the raw provider error stays in the logs; the client gets a stable, non-leaky code. The
    // conversation state is handed back unchanged, so a retry loses nothing.
    return { ...degraded, error: `model_${kind}`, runId, requestId: ctx.requestId!, state: input.state ?? null, foldedTurns: 0 };
  }
}
