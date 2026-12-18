"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Brain,
  Gauge,
  Megaphone,
  MessageSquareText,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProposalCard } from "@/components/proposal-card";
import { AgentTrace } from "@/components/agent-trace";
import { cn } from "@/lib/utils";
import { applyTraceEvent, type AgentEvent, type AgentTrace as Trace } from "@/lib/agent/trace";
import type { ProposedCampaign, RunMetrics } from "@/lib/agent/loop";
import type { Verification } from "@/lib/agent/verify";

type MemoryChip = { kind: string; content: string; source: string };

type ChatMsg = {
  role: "user" | "assistant";
  content: string;
  proposal?: ProposedCampaign | null;
  trace?: Trace;
  streaming?: boolean;
  error?: boolean;
  metrics?: RunMetrics | null;
  verification?: Verification | null;
  memories?: MemoryChip[];
};

// Starter prompts — tap to PREFILL the composer (the marketer reviews, then sends).
const SUGGESTIONS: { icon: LucideIcon; title: string; prompt: string }[] = [
  { icon: Megaphone, title: "Win back dormant VIPs", prompt: "Win back our dormant high-spenders." },
  { icon: Users, title: "Second purchase", prompt: "Convert new customers to a second purchase." },
  { icon: TrendingUp, title: "What's working?", prompt: "Which channel converts best for us, and how confident should we be?" },
  { icon: Brain, title: "Teach it a rule", prompt: "Remember: never offer more than 20% off. It's brand policy." },
];

const CAPABILITIES: { icon: LucideIcon; label: string; detail: string }[] = [
  { icon: TrendingUp, label: "Grounded", detail: "reads live data and past outcomes" },
  { icon: Brain, label: "Remembers", detail: "your preferences across sessions" },
  { icon: ShieldCheck, label: "Self-checks", detail: "every number before you see it" },
];

/** Parse one SSE block ("event: x\ndata: {...}") into { event, data }. */
function parseSSE(block: string): { event: string; data: unknown } | null {
  let event = "message";
  let data = "";
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data += line.slice(5).trim();
  }
  if (!data) return null;
  try {
    return { event, data: JSON.parse(data) };
  } catch {
    return null;
  }
}

type FinalPayload = {
  finalText?: string;
  proposedCampaign?: ProposedCampaign | null;
  error?: string | null;
  metrics?: RunMetrics | null;
  verification?: Verification | null;
  memories?: MemoryChip[];
  state?: string | null;
  foldedTurns?: number;
};

const fmtSecs = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);
const fmtUsd = (usd: number) => (usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(3)}`);

/** What the run cost and whether its answer was verified — the agent's receipts, inline. */
function RunFooter({ m }: { m: ChatMsg }) {
  const metrics = m.metrics;
  const v = m.verification;
  if (!metrics && !v) return null;
  const VerifyIcon = v && !v.passed ? ShieldAlert : ShieldCheck;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[11px] text-muted-foreground">
      {v && (
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-medium",
            v.passed ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-amber-500/10 text-amber-700 dark:text-amber-400"
          )}
          title={v.issues.length ? v.issues.map((i) => i.kind).join(", ") : "every number traced to a tool result"}
        >
          <VerifyIcon className="h-3 w-3" />
          {v.passed ? (v.revised ? "Verified · self-corrected" : `Verified · ${v.checkedNumbers} numbers`) : "Needs review"}
        </span>
      )}
      {metrics && (
        <>
          <span className="inline-flex items-center gap-1">
            <Gauge className="h-3 w-3" />
            {fmtSecs(metrics.latencyMs)}
          </span>
          <span>
            {metrics.llmCalls} model · {metrics.toolCalls} tool calls
          </span>
          <span className="tabular-nums">
            {(metrics.inputTokens + metrics.outputTokens).toLocaleString()} tokens
            {metrics.cachedInputTokens > 0 && ` (${Math.round((metrics.cachedInputTokens / Math.max(1, metrics.inputTokens)) * 100)}% cached)`}
          </span>
          {metrics.costUsd !== null && <span className="tabular-nums">{fmtUsd(metrics.costUsd)}</span>}
        </>
      )}
    </div>
  );
}

function MemoryChips({ memories }: { memories: MemoryChip[] }) {
  if (!memories.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5 px-1">
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-violet-600 dark:text-violet-400">
        <Brain className="h-3 w-3" /> Remembered
      </span>
      {memories.map((mem, i) => (
        <span
          key={i}
          title={`${mem.kind} · ${mem.source === "marketer" ? "you told Loop" : "recorded"}`}
          className="max-w-[260px] truncate rounded-full border border-violet-500/20 bg-violet-500/5 px-2 py-0.5 text-[11px] text-foreground/80"
        >
          {mem.content}
        </span>
      ))}
    </div>
  );
}

export function ChatPanel({ initialPrompt }: { initialPrompt?: string }) {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  // sealed conversation state from the server (summary of older turns + earlier tool evidence),
  // sent back as-is each turn; and how many leading turns that summary already covers
  const [convState, setConvState] = useState<string | null>(null);
  const [folded, setFolded] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const prefilledInitial = useRef(false);

  function prefill(text: string) {
    setInput(text);
    inputRef.current?.focus();
  }

  async function send(prompt: string) {
    const text = prompt.trim();
    if (!text || loading) return;

    // only the turns the summary doesn't cover yet (at most 40); the server's fold count is relative
    // to what we send, so remember where that window starts
    const unfolded = messages
      .filter((m) => !m.error && m.content)
      .map((m) => ({ role: m.role, content: m.content }))
      .slice(folded);
    const history = unfolded.slice(-40);
    const sentFrom = folded + (unfolded.length - history.length);

    setMessages((m) => [...m, { role: "user", content: text }, { role: "assistant", content: "", trace: [], streaming: true }]);
    setInput("");
    setLoading(true);

    const patchLast = (fn: (prev: ChatMsg) => ChatMsg) =>
      setMessages((ms) => {
        const copy = ms.slice();
        copy[copy.length - 1] = fn(copy[copy.length - 1]);
        return copy;
      });

    let trace: Trace = [];
    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prompt: text, history, state: convState }),
      });

      if (!res.ok || !res.body) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        const msg =
          res.status === 401
            ? "Your session expired — sign in again to keep working with Loop."
            : res.status === 429 && body?.error
              ? body.error
              : "I couldn't process that request.";
        patchLast((p) => ({ ...p, content: msg, error: true, streaming: false }));
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n\n")) !== -1) {
          const frame = buf.slice(0, nl);
          buf = buf.slice(nl + 2);
          const parsed = parseSSE(frame);
          if (!parsed) continue;

          if (parsed.event === "step" || parsed.event === "reasoning") {
            trace = applyTraceEvent(trace, parsed.data as AgentEvent);
            const snapshot = trace;
            patchLast((p) => ({ ...p, trace: snapshot }));
          } else if (parsed.event === "final") {
            const d = parsed.data as FinalPayload;
            if (d.state !== undefined) setConvState(d.state ?? null);
            if (d.foldedTurns) setFolded(sentFrom + d.foldedTurns);
            patchLast((p) => ({
              ...p,
              content: d.finalText ?? "…",
              proposal: d.proposedCampaign ?? null,
              error: !!d.error,
              streaming: false,
              trace,
              metrics: d.metrics ?? null,
              verification: d.verification ?? null,
              memories: d.memories ?? [],
            }));
          } else if (parsed.event === "error") {
            const d = parsed.data as { message?: string };
            patchLast((p) => ({ ...p, content: d.message ?? "Something went wrong.", error: true, streaming: false }));
          }
        }
      }
    } catch {
      patchLast((p) => ({ ...p, content: "Network error reaching Loop.", error: true, streaming: false }));
    } finally {
      setLoading(false);
      patchLast((p) => (p.streaming ? { ...p, streaming: false } : p));
    }
  }

  useEffect(() => {
    if (initialPrompt && !prefilledInitial.current) {
      prefilledInitial.current = true;
      setInput(initialPrompt);
      inputRef.current?.focus();
    }
  }, [initialPrompt]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, loading]);

  // auto-grow the composer up to ~6 lines
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  return (
    <div className="flex h-full flex-col">
      <div ref={scrollRef} className="flex-1 space-y-5 overflow-y-auto px-4 py-6">
        {messages.length === 0 && (
          <div className="mx-auto max-w-xl space-y-7 py-6 text-center animate-in fade-in duration-500">
            <div className="space-y-3">
              <div className="relative mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-violet-500 text-white shadow-lg shadow-primary/25">
                <Sparkles className="h-7 w-7" />
              </div>
              <div>
                <h2 className="text-xl font-semibold tracking-tight">What should we grow next?</h2>
                <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
                  Loop reads your live customer data and past results, proposes one campaign with its evidence, and
                  waits for your approval. It never sends anything on its own.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                {CAPABILITIES.map(({ icon: Icon, label, detail }) => (
                  <span key={label} className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs text-muted-foreground">
                    <Icon className="h-3.5 w-3.5 text-primary" />
                    <span className="font-medium text-foreground">{label}</span> {detail}
                  </span>
                ))}
              </div>
            </div>
            <div className="grid gap-2 text-left sm:grid-cols-2">
              {SUGGESTIONS.map(({ icon: Icon, title, prompt }) => (
                <button
                  key={title}
                  onClick={() => prefill(prompt)}
                  className="group flex items-start gap-3 rounded-xl border bg-card p-3 text-left transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{prompt}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m, i) => (
          <div
            key={i}
            className={cn("flex gap-3 animate-in fade-in slide-in-from-bottom-2 duration-300", m.role === "user" ? "justify-end" : "justify-start")}
          >
            {m.role === "assistant" && (
              <span className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-violet-500 text-white">
                <Sparkles className="h-3.5 w-3.5" />
              </span>
            )}
            <div className={cn("min-w-0 max-w-[88%] space-y-2", m.role === "user" && "items-end")}>
              {m.role === "assistant" && m.trace && (m.trace.length > 0 || m.streaming) && (
                <AgentTrace entries={m.trace} live={!!m.streaming} defaultOpen={false} />
              )}

              {m.role === "assistant" && m.memories && <MemoryChips memories={m.memories} />}

              {m.content && (
                <div
                  className={cn(
                    "whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed",
                    m.role === "user"
                      ? "rounded-br-md bg-primary text-primary-foreground shadow-sm"
                      : m.error
                        ? "bg-destructive/10 text-destructive"
                        : "rounded-tl-md border bg-card shadow-sm"
                  )}
                >
                  {m.content}
                </div>
              )}

              {m.proposal && <ProposalCard proposal={m.proposal} />}

              {m.role === "assistant" && !m.streaming && <RunFooter m={m} />}
            </div>
          </div>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="border-t bg-background/80 p-3 backdrop-blur"
      >
        <div className="flex items-end gap-2 rounded-2xl border bg-card p-2 shadow-sm transition-shadow focus-within:border-primary/50 focus-within:shadow-md">
          <MessageSquareText className="mb-2 ml-1 h-4 w-4 shrink-0 text-muted-foreground" />
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            aria-label="Message Loop"
            placeholder="Ask Loop to find an opportunity, or tell it something to remember…"
            disabled={loading}
            className="max-h-40 min-h-[36px] flex-1 resize-none bg-transparent px-1 py-2 text-sm outline-none placeholder:text-muted-foreground disabled:opacity-60"
          />
          <Button type="submit" size="icon" className="h-9 w-9 shrink-0 rounded-xl" disabled={loading || !input.trim()}>
            <ArrowUp className="h-4 w-4" />
          </Button>
        </div>
        <p className="mt-1.5 hidden px-1 text-[11px] text-muted-foreground sm:block">
          Enter to send · Shift+Enter for a new line · proposals always wait for your approval
        </p>
      </form>
    </div>
  );
}
