import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Opportunity } from "@/lib/opportunities";

/** One opportunity card. Open cards get an "Ask Loop →" deep link; in-progress/addressed show their
 *  state and are de-emphasized. Shared by the dashboard strip and the /opportunities history page. */
export function OpportunityCard({ o }: { o: Opportunity }) {
  const addressed = o.status === "addressed";
  return (
    <Card
      className={cn(
        "flex flex-col p-5 transition-shadow hover:shadow-pop",
        addressed && "bg-card/70 opacity-75"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="eyebrow">{o.segmentLabel}</span>
        {o.status === "in_progress" && <Badge variant="warning">In progress</Badge>}
        {o.status === "addressed" && <Badge variant="muted">Addressed</Badge>}
      </div>
      <h3 className="mt-2 text-[15px] font-semibold tracking-[-0.01em]">{o.title}</h3>
      <p className="mt-1.5 flex-1 text-sm leading-relaxed text-muted-foreground">{o.description}</p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
        <div className="text-xs">
          <span className="font-semibold">{o.metricPrimary}</span>
          <span className="text-muted-foreground"> · {o.metricSecondary}</span>
        </div>
        {o.status === "open" ? (
          <Button asChild size="sm" variant="outline">
            <Link href={`/loop?prompt=${encodeURIComponent(o.suggestedPrompt)}`}>
              Ask Loop <ArrowRight />
            </Link>
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">
            {addressed ? "Campaign completed for this segment." : "Campaign in flight for this segment."}
          </span>
        )}
      </div>
    </Card>
  );
}
