/**
 * Context engineering: what the model sees on every run, assembled in one place so the app and the
 * evals build it identically.
 *
 *   system   = versioned instructions + a delimited block of RECALLED MEMORY (long-term)
 *   messages = the conversation, COMPACTED when long: older turns are folded into a short running
 *              summary the client keeps, so context stays small, cheap and on-topic (short-term)
 *
 * Recall and compaction both stream a trace step, so the marketer can see what the agent remembered.
 */
import type { ChatMessage, LLMProvider } from "@/lib/llm";
import { formatMemoryBlock, recallMemories, type RecalledMemory } from "@/lib/memory/memory";
import { inSpan } from "@/lib/telemetry/tracing";
import { emitStep, nextStepId } from "./trace-bus";
import { SYSTEM_PROMPT } from "./prompts";
import type { ToolContext } from "./tools";

export type HistoryTurn = { role: "user" | "assistant"; content: string };

/** Keep this many recent turns verbatim; fold older ones into the summary. */
export const KEEP_RECENT_TURNS = 6;
/** Compact once the verbatim history exceeds this many characters (~1.5k tokens). */
export const COMPACT_AFTER_CHARS = 6_000;

export type AgentContext = {
  system: string;
  messages: ChatMessage[];
  memories: RecalledMemory[];
  /** Marketer-sourced text whose numbers count as grounded (recalled memories + summary). */
  groundingContext: string[];
  /** Present when older turns were folded; the client sends it back next time. */
  summary: string | null;
};

const SUMMARY_SYSTEM =
  "You compress a marketer's conversation with a CRM campaign assistant into a brief running summary for the assistant's own context. " +
  "Keep: the marketer's goals, constraints and preferences, segments/channels/offers discussed, proposals made (names) and decisions. " +
  "Drop pleasantries. Plain text, at most 8 short bullet lines. Never include customer phone numbers or emails.";

async function compact(provider: LLMProvider, previousSummary: string | null, older: HistoryTurn[]): Promise<string> {
  const transcript = older.map((t) => `${t.role === "user" ? "Marketer" : "Assistant"}: ${t.content}`).join("\n");
  const turn = await provider.runTurn({
    system: SUMMARY_SYSTEM,
    messages: [
      {
        role: "user",
        content: `${previousSummary ? `Summary so far:\n${previousSummary}\n\n` : ""}New turns to fold in:\n${transcript}\n\nWrite the updated summary.`,
      },
    ],
    tools: [],
  });
  return (turn.text ?? previousSummary ?? "").trim();
}

export async function buildAgentContext(input: {
  prompt: string;
  history?: HistoryTurn[];
  summary?: string | null;
  ctx: ToolContext;
  provider: LLMProvider;
  systemPrompt?: string;
}): Promise<AgentContext> {
  const history = (input.history ?? []).filter((m) => m.content?.trim());

  // ---- short-term: compact long conversations into a running summary ----
  let summary = input.summary?.trim() || null;
  let recent = history;
  const chars = history.reduce((n, t) => n + t.content.length, 0);
  if (history.length > KEEP_RECENT_TURNS && chars > COMPACT_AFTER_CHARS) {
    const older = history.slice(0, history.length - KEEP_RECENT_TURNS);
    recent = history.slice(-KEEP_RECENT_TURNS);
    const stepIndex = nextStepId();
    emitStep({ stepIndex, tool: "compact_context", args: {}, status: "running", resultSummary: null, ms: null });
    const t0 = performance.now();
    summary = await inSpan("compact_context", { "loopwise.context.folded_turns": older.length }, () => compact(input.provider, summary, older));
    emitStep({
      stepIndex,
      tool: "compact_context",
      args: {},
      status: "done",
      resultSummary: `folded ${older.length} older turns into a summary`,
      ms: Math.round(performance.now() - t0),
    });
  }

  // ---- long-term: recall memories relevant to this request ----
  const recallQuery = [input.prompt, ...recent.filter((t) => t.role === "user").slice(-2).map((t) => t.content)].join(" ");
  const stepIndex = nextStepId();
  const t0 = performance.now();
  const memories = await inSpan("recall_memory", {}, async (span) => {
    const m = await recallMemories(recallQuery, input.ctx.userId);
    span.setAttributes({ "loopwise.memory.recalled": m.length });
    return m;
  });
  emitStep({
    stepIndex,
    tool: "recall_memory",
    args: {},
    status: "done",
    resultSummary: memories.length
      ? `recalled ${memories.length} ${memories.length === 1 ? "memory" : "memories"}: ${memories.map((m) => `“${m.content.slice(0, 60)}”`).join(" · ")}`
      : "no relevant memories",
    ms: Math.round(performance.now() - t0),
  });

  const blocks = [input.systemPrompt ?? SYSTEM_PROMPT];
  const memoryBlock = formatMemoryBlock(memories);
  if (memoryBlock) blocks.push(memoryBlock);
  if (summary) {
    blocks.push(`## Earlier in this conversation (summary)\n${summary}`);
  }

  return {
    system: blocks.join("\n\n"),
    messages: [...recent.map((t) => ({ role: t.role, content: t.content }) as ChatMessage), { role: "user", content: input.prompt }],
    memories,
    groundingContext: [...memories.map((m) => m.content), ...(summary ? [summary] : [])],
    summary,
  };
}
