import Link from "next/link";
import { ArrowRight, Zap } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { inr } from "@/lib/utils";
import type { TriggerSuggestion } from "@/lib/triggers/rules";

/** A trigger Loop autonomously DETECTED and PREPARED. "Review & propose" deep-links into the agent
 *  prefilled — the human approves in the existing propose → approve → fire flow. Never auto-sends. */
export function TriggerCard({ t }: { t: TriggerSuggestion }) {
  return (
    <Card className="group relative flex flex-col overflow-hidden p-5 transition-shadow hover:shadow-pop">
      {/* a thin brand rule marks agent-prepared work */}
      <span aria-hidden className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-primary via-primary/60 to-transparent" />
      <div className="flex items-center gap-1.5 font-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-primary">
        <Zap className="h-3.5 w-3.5" /> Loop prepared this
      </div>
      <h3 className="mt-2 text-[15px] font-semibold tracking-[-0.01em]">{t.title}</h3>
      <p className="mt-1.5 flex-1 text-sm leading-relaxed text-muted-foreground">{t.rationale}</p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span>
            <span className="font-semibold tabular-nums">{t.count}</span>{" "}
            <span className="text-muted-foreground">customers</span>
          </span>
          <span>
            <span className="font-semibold tabular-nums">{inr(t.value)}</span>{" "}
            <span className="text-muted-foreground">at stake</span>
          </span>
          {t.channelLabel && (
            <span title={t.channelReason ?? undefined} className="text-muted-foreground">
              via <span className="font-medium text-foreground">{t.channelLabel}</span>
            </span>
          )}
        </div>
        <Button asChild size="sm">
          <Link href={`/loop?prompt=${encodeURIComponent(t.suggestedPrompt)}`}>
            Review &amp; propose <ArrowRight />
          </Link>
        </Button>
      </div>
    </Card>
  );
}
