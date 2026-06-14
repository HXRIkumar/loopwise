import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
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
        "flex flex-col border-primary/20 transition-colors hover:border-primary/40",
        addressed && "opacity-70"
      )}
    >
      <CardContent className="flex flex-1 flex-col gap-2 p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{o.segmentLabel}</span>
          {o.status === "in_progress" && <Badge variant="warning">In progress</Badge>}
          {o.status === "addressed" && <Badge variant="muted">Addressed</Badge>}
        </div>
        <div className="font-medium">{o.title}</div>
        <p className="flex-1 text-sm text-muted-foreground">{o.description}</p>
        <div className="text-xs font-medium text-primary">
          {o.metricPrimary} · {o.metricSecondary}
        </div>
        {o.status === "open" ? (
          <Button asChild size="sm" variant="outline" className="mt-1 w-fit">
            <Link href={`/loop?prompt=${encodeURIComponent(o.suggestedPrompt)}`}>
              Ask Loop <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        ) : (
          <span className="mt-1 text-xs text-muted-foreground">
            {addressed ? "Campaign completed for this segment." : "Campaign in flight for this segment."}
          </span>
        )}
      </CardContent>
    </Card>
  );
}
