"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Sparkles, X, PlayCircle, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GuidedTour } from "@/components/guided-tour";

/**
 * One-time welcome nudge — appears shortly after the first load, offers the tour or the agent, auto-
 * dismisses, and never re-shows once gone. Session-scoped React state only (no storage); mounted ONCE
 * in the root layout (which persists across client navigation) so it fires a single time per session.
 * Non-blocking toast (top-right desktop / below the mobile bar), clear of the bottom-right launcher.
 */
export function WelcomeToast() {
  const [phase, setPhase] = useState<"pending" | "shown" | "done">("pending");
  const [tourOpen, setTourOpen] = useState(false);

  // appear shortly after first load
  useEffect(() => {
    const t = setTimeout(() => setPhase((p) => (p === "pending" ? "shown" : p)), 1200);
    return () => clearTimeout(t);
  }, []);

  // auto-dismiss if untouched
  useEffect(() => {
    if (phase !== "shown") return;
    const t = setTimeout(() => setPhase("done"), 12000);
    return () => clearTimeout(t);
  }, [phase]);

  return (
    <>
      <GuidedTour open={tourOpen} onOpenChange={setTourOpen} />
      {phase === "shown" && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-4 top-16 z-50 rounded-xl border border-primary/30 bg-card p-4 shadow-lg motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 sm:inset-x-auto sm:right-6 sm:top-6 sm:max-w-sm"
        >
          <button
            type="button"
            onClick={() => setPhase("done")}
            aria-label="Dismiss"
            className="absolute right-2 top-2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="flex items-start gap-2 pr-5">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <p className="text-sm leading-relaxed">
              <span className="font-medium">👋 New here?</span>{" "}
              <span className="text-muted-foreground">
                Loop can propose a full campaign for you — or take the 60-sec tour.
              </span>
            </p>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => { setTourOpen(true); setPhase("done"); }}>
              <PlayCircle className="h-4 w-4" /> Take the tour
            </Button>
            <Button asChild size="sm" variant="outline" onClick={() => setPhase("done")}>
              <Link href="/loop">
                Ask Loop <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
