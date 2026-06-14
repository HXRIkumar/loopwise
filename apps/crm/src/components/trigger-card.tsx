import Link from "next/link";
import { ArrowRight, Zap } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { inr } from "@/lib/utils";
import type { TriggerSuggestion } from "@/lib/triggers/rules";

/** A trigger Loop autonomously DETECTED and PREPARED. "Review & propose" deep-links into the agent
 *  prefilled — the human approves in the existing propose → approve → fire flow. Never auto-sends. */
export function TriggerCard({ t }: { t: TriggerSuggestion }) {
  return (
    <Card className="flex flex-col border-primary/20 transition-colors hover:border-primary/40">
      <CardContent className="flex flex-1 flex-col gap-2 p-5">
        <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-primary">
          <Zap className="h-3.5 w-3.5" /> Loop prepared this
        </div>
        <div className="font-medium">{t.title}</div>
        <p className="flex-1 text-sm text-muted-foreground">{t.rationale}</p>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-primary">
            {t.count} customers · {inr(t.value)}
          </span>
          {t.channelLabel && (
            <span
              title={t.channelReason ?? undefined}
              className="rounded-full border border-primary/20 bg-primary/[0.06] px-2 py-0.5 text-primary"
            >
              via {t.channelLabel}
            </span>
          )}
        </div>
        <Button asChild size="sm" variant="outline" className="mt-1 w-fit">
          <Link href={`/loop?prompt=${encodeURIComponent(t.suggestedPrompt)}`}>
            Review &amp; propose <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
