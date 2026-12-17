/**
 * Runs ONE golden case through the real agent loop (real tools, real eval DB) with a live,
 * recording or replaying model, then grades it. Promptfoo calls this per test case.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { createProvider, withTelemetry, type ChatMessage, type LLMProvider } from "@/lib/llm";
import { TOOLS } from "@/lib/agent/tools";
import { runAgentLoop, type RunMetrics } from "@/lib/agent/loop";
import { SYSTEM_PROMPT, PROMPT_VERSION } from "@/lib/agent/prompts";
import { GoldenCaseSchema, gradeRun, type GoldenCase, type Grade } from "./graders";
import { loadCassette, RecordingProvider, ReplayProvider, type EvalMode } from "./cassette";

export const EVALS_DIR = path.resolve(__dirname, "..");
export const CASSETTE_DIR = path.join(EVALS_DIR, "cassettes");

export function loadGolden(): GoldenCase[] {
  const raw = JSON.parse(readFileSync(path.join(EVALS_DIR, "golden.json"), "utf8")) as unknown[];
  const cases = raw.map((c) => GoldenCaseSchema.parse(c));
  const ids = new Set<string>();
  for (const c of cases) {
    if (ids.has(c.id)) throw new Error(`duplicate golden case id: ${c.id}`);
    ids.add(c.id);
  }
  return cases;
}

export function evalMode(): EvalMode {
  const m = (process.env.EVAL_MODE ?? "replay").toLowerCase();
  if (m !== "replay" && m !== "record" && m !== "live") throw new Error(`EVAL_MODE must be replay|record|live, got ${m}`);
  return m;
}

export type CaseResult = {
  caseId: string;
  category: string;
  mode: EvalMode;
  promptVersion: string;
  grade: Grade;
  metrics: RunMetrics;
  finalText: string;
  tools: { name: string; ok: boolean; args: Record<string, unknown> }[];
  proposal: { channel: string; audienceSize: number; name: string } | null;
  error?: string;
};

export async function runCase(c: GoldenCase, mode: EvalMode = evalMode()): Promise<CaseResult> {
  let provider: LLMProvider;
  let recorder: RecordingProvider | null = null;
  if (mode === "replay") {
    const cassette = loadCassette(CASSETTE_DIR, c.id);
    if (!cassette) throw new Error(`no cassette for "${c.id}". Record one with: npm run eval:record`);
    provider = new ReplayProvider(cassette);
  } else {
    const live = withTelemetry(createProvider());
    if (mode === "record") recorder = new RecordingProvider(live);
    provider = recorder ?? live;
  }

  const messages: ChatMessage[] = [...(c.history ?? []), { role: "user", content: c.prompt }];
  const result = await runAgentLoop({
    provider,
    tools: TOOLS,
    system: SYSTEM_PROMPT,
    messages,
    ctx: { userId: null, requestId: `eval-${c.id}` },
  });
  recorder?.save(CASSETTE_DIR, c.id, PROMPT_VERSION);

  const grade = gradeRun(c, result, { systemPrompt: SYSTEM_PROMPT });
  return {
    caseId: c.id,
    category: c.category,
    mode,
    promptVersion: PROMPT_VERSION,
    grade,
    metrics: result.metrics!,
    finalText: result.finalText,
    tools: result.toolTrace.map((t) => ({ name: t.name, ok: t.ok, args: t.args })),
    proposal: result.proposedCampaign
      ? { channel: result.proposedCampaign.channel, audienceSize: result.proposedCampaign.audienceSize, name: result.proposedCampaign.name }
      : null,
  };
}
