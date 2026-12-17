import { Check, X } from "lucide-react";
import type { CampaignStatus } from "@prisma/client";
import { cn } from "@/lib/utils";

/**
 * The campaign lifecycle — Loopwise's one recurring motif. Every campaign walks the same loop:
 * Loop proposes → a human approves → delivery runs → the outcome is attributed (and feeds the next
 * proposal). These components draw that sequence from the campaign's REAL status, at three sizes:
 *   LifecyclePips  — four ticks for table rows
 *   LifecycleTrack — the stepper on the campaign page, with real timestamps per stage
 *   LoopOverview   — the dashboard strip: how many campaigns sit at each stage, closing the loop
 */
export const LIFECYCLE: { key: Exclude<CampaignStatus, "FAILED">; label: string; hint: string }[] = [
  { key: "PROPOSED", label: "Proposed", hint: "Loop drafted it" },
  { key: "APPROVED", label: "Approved", hint: "A human signed off" },
  { key: "SENDING", label: "Sending", hint: "Delivery in flight" },
  { key: "COMPLETED", label: "Completed", hint: "Outcome attributed" },
];

/** Where a status sits on the loop. FAILED stops at the delivery stage. */
export function lifecyclePosition(status: CampaignStatus): { index: number; failed: boolean } {
  if (status === "FAILED") return { index: 2, failed: true };
  return { index: LIFECYCLE.findIndex((s) => s.key === status), failed: false };
}

export function LifecyclePips({ status, className }: { status: CampaignStatus; className?: string }) {
  const { index, failed } = lifecyclePosition(status);
  const done = status === "COMPLETED";
  return (
    <span
      className={cn("inline-flex items-center gap-[3px]", className)}
      role="img"
      aria-label={`Lifecycle: step ${index + 1} of ${LIFECYCLE.length}`}
    >
      {LIFECYCLE.map((s, i) => (
        <span
          key={s.key}
          className={cn(
            "h-1.5 w-3.5 rounded-full",
            i > index && "bg-foreground/10",
            i < index && "bg-primary/70",
            i === index &&
              (failed
                ? "bg-destructive"
                : done
                  ? "bg-success"
                  : status === "SENDING"
                    ? "animate-pulse bg-warning"
                    : "bg-primary")
          )}
        />
      ))}
    </span>
  );
}

export function LifecycleTrack({
  status,
  times,
}: {
  status: CampaignStatus;
  /** Pre-formatted, real timestamps per stage (omit a stage when it hasn't happened / isn't recorded). */
  times?: Partial<Record<(typeof LIFECYCLE)[number]["key"], string>>;
}) {
  const { index, failed } = lifecyclePosition(status);
  return (
    // vertical on phones, horizontal from sm up
    <ol className="relative grid grid-cols-1 sm:grid-cols-4">
      {LIFECYCLE.map((s, i) => {
        const reached = i < index || (i === index && (status === "COMPLETED" || !failed));
        const current = i === index;
        const isFailedStep = failed && current;
        return (
          <li
            key={s.key}
            className="relative flex min-w-0 flex-row items-start gap-3 pb-4 last:pb-0 sm:flex-col sm:gap-2 sm:pb-0 sm:pr-2"
          >
            {/* connector to the next stage */}
            {i < LIFECYCLE.length - 1 && (
              <span
                aria-hidden
                className={cn(
                  "absolute bottom-0 left-[11px] top-7 w-px sm:bottom-auto sm:left-7 sm:right-1 sm:top-[11px] sm:h-px sm:w-auto",
                  i < index ? "bg-primary/50" : "bg-border"
                )}
              />
            )}
            <span
              className={cn(
                "relative z-10 flex h-[23px] w-[23px] items-center justify-center rounded-full border text-[10px] font-semibold",
                isFailedStep && "border-destructive bg-destructive text-white",
                !isFailedStep && i < index && "border-primary bg-primary text-primary-foreground",
                !isFailedStep && current && status === "COMPLETED" && "border-success bg-success text-white",
                !isFailedStep &&
                  current &&
                  status !== "COMPLETED" &&
                  "border-primary bg-card text-primary ring-4 ring-primary/10",
                i > index && "bg-card text-muted-foreground"
              )}
            >
              {isFailedStep ? (
                <X className="h-3 w-3" />
              ) : i < index || (current && status === "COMPLETED") ? (
                <Check className="h-3 w-3" />
              ) : (
                <span className="font-mono">{i + 1}</span>
              )}
              {current && status === "SENDING" && (
                <span className="absolute inset-0 animate-ping rounded-full border border-primary/50" />
              )}
            </span>
            <span className="w-full min-w-0 pt-0.5 sm:pt-0">
              <span
                className={cn(
                  "block text-[13px] font-medium leading-tight",
                  reached || current ? "text-foreground" : "text-muted-foreground"
                )}
              >
                {isFailedStep ? "Failed" : s.label}
              </span>
              <span className="mt-0.5 block truncate font-mono text-[10.5px] text-muted-foreground">
                {times?.[s.key] ?? (current && !failed ? s.hint : i > index ? "—" : s.hint)}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Dashboard strip: real campaign counts per stage, with the return arc that closes the loop. */
export function LoopOverview({
  counts,
  failed,
}: {
  counts: Record<(typeof LIFECYCLE)[number]["key"], number>;
  failed: number;
}) {
  return (
    <div className="relative pb-9">
      <ol className="relative grid grid-cols-4">
        <span aria-hidden className="absolute left-[12.5%] right-[12.5%] top-4 h-px bg-border" />
        {LIFECYCLE.map((s) => {
          const n = counts[s.key];
          return (
            <li key={s.key} className="relative flex flex-col items-center text-center">
              <span
                className={cn(
                  "relative z-10 flex h-8 min-w-8 items-center justify-center rounded-full border bg-card px-2 text-sm font-semibold tabular-nums shadow-xs",
                  n > 0 && s.key === "COMPLETED" && "border-success/40 text-success",
                  n > 0 && s.key === "SENDING" && "border-warning/40 text-warning",
                  n > 0 && (s.key === "PROPOSED" || s.key === "APPROVED") && "border-primary/30 text-primary",
                  n === 0 && "text-muted-foreground"
                )}
              >
                {n}
              </span>
              <span className="mt-2 text-[13px] font-medium">{s.label}</span>
              <span className="hidden text-[11px] text-muted-foreground sm:block">{s.hint}</span>
            </li>
          );
        })}
      </ol>
      {/* the return arc: outcomes flow back into the next proposal */}
      <div
        aria-hidden
        className="absolute bottom-2 left-[12.5%] right-[12.5%] h-5 rounded-b-xl border-x border-b border-dashed border-primary/35"
      />
      <span className="absolute bottom-0 left-1/2 -translate-x-1/2 whitespace-nowrap bg-card px-2 font-mono text-[10px] uppercase tracking-[0.06em] text-primary/80">
        learnings feed the next proposal{failed > 0 ? ` · ${failed} failed` : ""}
      </span>
    </div>
  );
}
