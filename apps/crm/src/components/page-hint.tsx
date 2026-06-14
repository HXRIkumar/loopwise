"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { Lightbulb, X, HelpCircle } from "lucide-react";

/**
 * Per-page first-time hints (B2). A session-scoped context (NO browser storage) tracks which pages'
 * hints were dismissed. It lives in the root layout, which doesn't remount on navigation, so a hint
 * shows once per session even as you move between pages. Dismiss hides it; a small "?" replays it so
 * a reviewer can re-trigger. Reduced-motion respected (entrance only under motion-safe).
 */
type HintContext = {
  isDismissed: (key: string) => boolean;
  dismiss: (key: string) => void;
  replay: (key: string) => void;
};

const Ctx = createContext<HintContext | null>(null);

export function PageHintProvider({ children }: { children: React.ReactNode }) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const isDismissed = useCallback((k: string) => dismissed.has(k), [dismissed]);
  const dismiss = useCallback((k: string) => setDismissed((s) => new Set(s).add(k)), []);
  const replay = useCallback(
    (k: string) =>
      setDismissed((s) => {
        const next = new Set(s);
        next.delete(k);
        return next;
      }),
    []
  );
  return <Ctx.Provider value={{ isDismissed, dismiss, replay }}>{children}</Ctx.Provider>;
}

export function PageHint({ pageKey, children }: { pageKey: string; children: React.ReactNode }) {
  const ctx = useContext(Ctx);
  if (!ctx) return null; // provider not mounted → render nothing (never blocks)

  if (ctx.isDismissed(pageKey)) {
    return (
      <button
        type="button"
        onClick={() => ctx.replay(pageKey)}
        aria-label="Show tip"
        className="inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
      >
        <HelpCircle className="h-3.5 w-3.5" /> Tip
      </button>
    );
  }

  return (
    <div
      role="note"
      className="flex items-start gap-2 rounded-lg border border-primary/20 bg-primary/[0.04] px-3 py-2 text-xs text-foreground/80 motion-safe:animate-in motion-safe:fade-in"
    >
      <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
      <span className="flex-1 leading-relaxed">{children}</span>
      <button
        type="button"
        onClick={() => ctx.dismiss(pageKey)}
        aria-label="Dismiss tip"
        className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
