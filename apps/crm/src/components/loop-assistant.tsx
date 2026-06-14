"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Send, Loader2, ArrowUpRight, Eye, Plus, Search, Sparkles } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { PageContext } from "@/lib/assistant/page-context";
import type { ResolvedAction, ActionIcon } from "@/lib/assistant/actions";

type Msg = { role: "user" | "assistant"; text: string; actions?: ResolvedAction[] };

const ACTION_ICON: Record<ActionIcon, typeof Plus> = { plus: Plus, send: Send, sparkles: Sparkles, search: Search };

const STARTERS = ["What's on this page?", "What should I do next?", "Who's most at risk?"];

/**
 * Page-aware Loop assistant (Item 9). On open it shows what it can see on the CURRENT page (real
 * context from /api/assistant) + suggested next actions as deep links. Answers questions grounded in
 * that context. READ-ONLY: it never fires/deletes/mutates — for that it points to the agent (/loop)
 * or the builder, where a human approves. Lives in the floating launcher on every page.
 */
export function LoopAssistant({ pathname }: { pathname: string }) {
  const [ctx, setCtx] = useState<PageContext | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Load the current page's context on open / route change (async setState — lint-safe).
  useEffect(() => {
    let cancelled = false;
    fetch("/api/assistant", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pathname }),
    })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => !cancelled && setCtx(d.context ?? null))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs, busy]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setMsgs((m) => [...m, { role: "user", text: q }]);
    setInput("");
    setBusy(true);
    try {
      const r = await fetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pathname, question: q }),
      });
      const d = await r.json().catch(() => null);
      setMsgs((m) => [
        ...m,
        { role: "assistant", text: d?.answer ?? "Sorry, I couldn't answer that right now.", actions: d?.actions ?? [] },
      ]);
      if (d?.context) setCtx(d.context);
    } catch {
      setMsgs((m) => [...m, { role: "assistant", text: "Network error — try again." }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div ref={scrollRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {/* What I can see on this page */}
        {ctx && (
          <div className="space-y-2 rounded-lg border border-primary/20 bg-primary/[0.03] p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
              <Eye className="h-3.5 w-3.5" /> On this page · {ctx.title}
            </div>
            <ul className="space-y-1 text-xs text-muted-foreground">
              {ctx.facts.map((f, i) => (
                <li key={i} className="flex gap-1.5">
                  <span className="text-primary">•</span>
                  <span>{f}</span>
                </li>
              ))}
            </ul>
            {ctx.suggestions.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {ctx.suggestions.map((s) => (
                  <Link
                    key={s.href}
                    href={s.href}
                    className="inline-flex items-center gap-1 rounded-full border border-primary/20 bg-card px-2.5 py-0.5 text-[11px] text-primary hover:bg-primary/10"
                  >
                    {s.label} <ArrowUpRight className="h-3 w-3" />
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex flex-col items-start gap-1.5"}>
            <div
              className={
                m.role === "user"
                  ? "max-w-[85%] self-end rounded-2xl rounded-br-sm bg-primary px-3 py-2 text-sm text-primary-foreground"
                  : "max-w-[85%] rounded-2xl rounded-bl-sm border bg-card px-3 py-2 text-sm"
              }
            >
              {m.text}
            </div>
            {/* Part 4: typed action buttons — navigations / form-opens the human completes. */}
            {m.role === "assistant" && m.actions && m.actions.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {m.actions.map((a) => {
                  const Icon = ACTION_ICON[a.icon];
                  return (
                    <Link
                      key={a.id}
                      href={a.href}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/[0.06] px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/10"
                    >
                      <Icon className="h-3.5 w-3.5" /> {a.label}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        ))}

        {busy && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loop is reading the page…
          </div>
        )}

        {msgs.length === 0 && (
          <div className="flex flex-wrap gap-1.5">
            {STARTERS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => ask(s)}
                className="rounded-full border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted"
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
        className="flex items-center gap-2 border-t p-3"
      >
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about this page…"
          className="h-9"
          disabled={busy}
        />
        <Button type="submit" size="icon" className="h-9 w-9 shrink-0" disabled={busy || !input.trim()}>
          <Send className="h-4 w-4" />
        </Button>
      </form>
    </div>
  );
}
