/**
 * Runs ONE golden case through the real agent loop (real tools, real eval DB) with a live,
 * recording or replaying model, then grades it. Promptfoo calls this per test case.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createProvider, withTelemetry, type LLMProvider } from "@/lib/llm";
import { TOOLS } from "@/lib/agent/tools";
import { runAgentLoop, type RunMetrics } from "@/lib/agent/loop";
import { SYSTEM_PROMPT, PROMPT_VERSION } from "@/lib/agent/prompts";
import { buildAgentContext, type HistoryTurn } from "@/lib/agent/context";
import { carryState, type ConversationState } from "@/lib/agent/conversation-state";
import { prisma } from "@/lib/prisma";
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
  verification?: { passed: boolean; revised: boolean; issues: string[] };
  /** The same graders on the model's own draft, before the live verifier touched it. */
  modelAlone: { pass: boolean; ungroundedNumbers: number; changedByVerifier: boolean; failed: string[]; draftUngrounded?: string[] };
  memoriesRecalled?: number;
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

  // every RUN is its own user and request: seeded memories can't leak between concurrent runs, and
  // a repeat (--repeat=k) can't get an earlier repeat's campaign back from proposal dedupe
  const runId = randomUUID().slice(0, 8);
  const ctx = { userId: `eval-${c.id}-${runId}`, requestId: `eval-${c.id}-${runId}` };
  await prisma.agentMemory.deleteMany({ where: { ownerUserId: ctx.userId } });
  if (c.memories?.length) {
    await prisma.agentMemory.createMany({
      data: c.memories.map((m) => ({ ownerUserId: ctx.userId, kind: m.kind, content: m.content, source: "marketer" })),
    });
  }

  // one run per turn; state and unfolded history carry over exactly as in the app
  // (runAgent + chat panel), so multi-turn cases test the shipped path
  const prompts = [c.prompt, ...(c.followUps ?? [])];
  let history: HistoryTurn[] = [...(c.history ?? [])];
  let state: ConversationState | null = null;
  let foldedTurns = 0;
  let context!: Awaited<ReturnType<typeof buildAgentContext>>;
  let result!: Awaited<ReturnType<typeof runAgentLoop>>;
  for (const prompt of prompts) {
    context = await buildAgentContext({ prompt, history, state, ctx, provider, compactAfterTurns: c.compactAfterTurns });
    result = await runAgentLoop({
      provider,
      tools: TOOLS,
      system: context.system,
      instructions: SYSTEM_PROMPT,
      messages: context.messages,
      groundingContext: context.groundingContext,
      ctx,
    });
    foldedTurns += context.foldedTurns;
    state = carryState(state, ctx.userId, context.summary, result.toolTrace);
    history = [...history.slice(context.foldedTurns), { role: "user", content: prompt }, { role: "assistant", content: result.finalText }];
  }
  // what save_memory actually stored this run (seeded memories excluded)
  const seeded = new Set((c.memories ?? []).map((m) => m.content));
  const storedMemories = (await prisma.agentMemory.findMany({ where: { ownerUserId: ctx.userId }, select: { content: true } }))
    .map((m) => m.content)
    .filter((m) => !seeded.has(m));
  await prisma.agentMemory.deleteMany({ where: { ownerUserId: ctx.userId } });
  recorder?.save(CASSETTE_DIR, c.id, PROMPT_VERSION);

  const gradeOpts = { systemPrompt: SYSTEM_PROMPT, groundingContext: context.groundingContext };
  const grade = gradeRun(c, { ...result, storedMemories, foldedTurns }, gradeOpts);
  // the live verifier runs the same checks and may revise or repair the answer, so grading only its
  // output would partly measure the verifier: grade the model's draft too
  const draft = result.verification?.draft;
  const raw = draft === undefined ? grade : gradeRun(c, { ...result, finalText: draft, storedMemories, foldedTurns }, gradeOpts);
  return {
    caseId: c.id,
    category: c.category,
    mode,
    promptVersion: PROMPT_VERSION,
    grade,
    metrics: result.metrics!,
    finalText: result.finalText,
    tools: result.toolTrace.map((t) => ({ name: t.name, ok: t.ok, args: t.args })),
    ...(result.verification && {
      verification: {
        passed: result.verification.passed,
        revised: result.verification.revised,
        issues: result.verification.issues.map((i) => i.kind),
      },
    }),
    modelAlone: {
      pass: raw.pass,
      ungroundedNumbers: raw.ungroundedNumbers.length,
      changedByVerifier: draft !== undefined,
      failed: raw.checks.filter((x) => !x.pass).map((x) => x.name),
      ...(raw.ungroundedNumbers.length && { draftUngrounded: raw.ungroundedNumbers }),
    },
    memoriesRecalled: context.memories.length,
    proposal: result.proposedCampaign
      ? { channel: result.proposedCampaign.channel, audienceSize: result.proposedCampaign.audienceSize, name: result.proposedCampaign.name }
      : null,
  };
}
