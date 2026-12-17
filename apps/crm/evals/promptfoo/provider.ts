/**
 * Promptfoo custom provider: runs a golden case through the real Loopwise agent loop.
 * Mode comes from EVAL_MODE (replay | record | live); see evals/README.md.
 */
import "../lib/setup-env"; // must be first: env + eval DB before any app module loads Prisma
import { evalMode, loadGolden, runCase } from "../lib/run-case";

type CallContext = { vars: Record<string, unknown> };

const golden = new Map(loadGolden().map((c) => [c.id, c]));

export default class LoopwiseAgentProvider {
  id() {
    return `loopwise-agent (${evalMode()})`;
  }

  async callApi(_prompt: string, context?: CallContext) {
    const id = String(context?.vars?.id ?? "");
    const c = golden.get(id);
    if (!c) return { error: `unknown golden case id "${id}"` };
    try {
      const r = await runCase(c);
      const m = r.metrics;
      return {
        output: r,
        latencyMs: m.latencyMs,
        cost: m.costUsd ?? undefined,
        tokenUsage: {
          total: m.inputTokens + m.outputTokens,
          prompt: m.inputTokens,
          completion: m.outputTokens,
          cached: m.cachedInputTokens,
          numRequests: m.llmCalls,
        },
      };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }
}
