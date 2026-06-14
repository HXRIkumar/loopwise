import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ChurnBand } from "@/lib/predict/score";

const CHURN_META: Record<ChurnBand, { label: string; variant: "destructive" | "warning" | "success" }> = {
  high: { label: "High", variant: "destructive" },
  medium: { label: "Medium", variant: "warning" },
  low: { label: "Low", variant: "success" },
};

/** Churn-risk band as a colored badge. Title carries the raw 0..1 score for transparency on hover. */
export function ChurnBadge({ band, score }: { band: ChurnBand; score?: number }) {
  const m = CHURN_META[band];
  return (
    <Badge variant={m.variant} title={score != null ? `churn risk ${(score * 100).toFixed(0)}%` : undefined}>
      {m.label}
    </Badge>
  );
}

/** Compact purchase-likelihood meter — a violet bar + percentage. Heuristic estimate, not a promise. */
export function LikelihoodMeter({ value, className }: { value: number; className?: string }) {
  const pct = Math.round(value * 100);
  return (
    <div className={cn("flex items-center gap-2", className)} title={`purchase likelihood ${pct}%`}>
      <div className="h-1.5 w-14 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-xs tabular-nums text-muted-foreground">{pct}%</span>
    </div>
  );
}
