"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Sparkles, X } from "lucide-react";
import { LoopAssistant } from "@/components/loop-assistant";
import { cn } from "@/lib/utils";

/** Floating, page-aware Loop assistant on every page (hidden on the full /loop agent page). It reads
 *  the current page's real context and answers grounded questions; it deep-links to the agent/builder
 *  for anything that sends or changes data (read-only, human-in-the-loop). */
// Shared FAB position (so the button + the first-time pulse ring align exactly).
const FAB_POSITION = {
  bottom: "max(1.25rem, env(safe-area-inset-bottom))",
  right: "max(1.25rem, env(safe-area-inset-right))",
} as const;

export function FloatingLoop() {
  const [open, setOpen] = useState(false);
  // First-time attention pulse — on by default, turned off after a few seconds / on first interaction.
  // prefers-reduced-motion users never see it (the ring uses motion-reduce:hidden).
  const [pulse, setPulse] = useState(true);
  const pathname = usePathname();

  // Close on Escape (mobile + desktop). Hook runs before the early return to keep hook order stable.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // Stop the first-time pulse after a few seconds (setState only inside the timer callback — not a
  // synchronous set-in-effect). First interaction also stops it via the button onClick.
  useEffect(() => {
    const t = setTimeout(() => setPulse(false), 6000);
    return () => clearTimeout(t);
  }, []);

  if (pathname.startsWith("/loop")) return null;

  return (
    <>
      {open && (
        <div
          style={{
            bottom: "calc(max(1.25rem, env(safe-area-inset-bottom)) + 4.25rem)",
            right: "max(1.25rem, env(safe-area-inset-right))",
          }}
          className="fixed z-50 flex h-[560px] max-h-[calc(100dvh-7rem)] w-[400px] max-w-[calc(100vw-2.5rem)] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl"
        >
          <div className="flex items-center justify-between border-b bg-primary/[0.04] px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-primary">
              <Sparkles className="h-4 w-4" /> Loop
            </div>
            <button
              onClick={() => setOpen(false)}
              className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="min-h-0 flex-1">
            <LoopAssistant pathname={pathname} />
          </div>
        </div>
      )}

      {/* first-time attention pulse — behind the button, never intercepts taps, reduced-motion safe */}
      {pulse && !open && (
        <span
          aria-hidden
          style={FAB_POSITION}
          className="pointer-events-none fixed z-[59] h-14 w-14 animate-ping rounded-full bg-primary/40 motion-reduce:hidden"
        />
      )}

      <button
        type="button"
        onClick={() => {
          setOpen((o) => !o);
          setPulse(false);
        }}
        style={FAB_POSITION}
        className={cn(
          "fixed z-[60] flex h-14 w-14 touch-manipulation items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105 motion-reduce:transition-none"
        )}
        aria-label={open ? "Close Loop" : "Open Loop"}
        aria-expanded={open}
      >
        {open ? <X className="h-6 w-6" /> : <Sparkles className="h-6 w-6" />}
      </button>
    </>
  );
}
