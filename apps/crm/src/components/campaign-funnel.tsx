"use client";

import { IndianRupee, ShoppingBag, AlertTriangle } from "lucide-react";
import { useCampaignFunnel, type ConnMode } from "@/hooks/use-campaign-funnel";
import { Skeleton } from "@/components/ui/skeleton";
import { inr } from "@/lib/utils";
import { cn } from "@/lib/utils";

// One hue, deep → light down the funnel; conversion in green.
const STAGE_COLOR: Record<string, string> = {
  sent: "var(--funnel-1)",
  delivered: "var(--funnel-2)",
  opened: "var(--funnel-3)",
  read: "var(--funnel-4)",
  clicked: "var(--funnel-5)",
  converted: "var(--funnel-convert)",
};

function LiveBadge({ mode, settled }: { mode: ConnMode; settled: boolean }) {
  if (settled) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground">
        <span className="h-1.5 w-1.5 rounded-full bg-success" />
        Final
      </span>
    );
  }
  const label = mode === "realtime" ? "Live · realtime" : mode === "polling" ? "Live · every 3s" : "Connecting…";
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-success/25 bg-success/[0.07] px-2 py-0.5 font-mono text-[10.5px] text-success">
      <span className="relative flex h-1.5 w-1.5">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
        <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-success" />
      </span>
      {label}
    </span>
  );
}

export function CampaignFunnel({ campaignId }: { campaignId: string }) {
  const { data, mode } = useCampaignFunnel(campaignId);

  if (!data) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading delivery funnel">
        <Skeleton className="h-4 w-40" />
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-7 w-full" style={{ width: `${100 - i * 12}%` }} />
        ))}
      </div>
    );
  }

  const sent = data.stages[0]?.count ?? 0;
  const settled = data.campaign.status === "COMPLETED" || data.campaign.status === "FAILED";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-[-0.01em]">Delivery funnel</h2>
          <p className="text-xs text-muted-foreground">
            Furthest stage each of {data.total} messages reached
            {data.queued > 0 ? ` · ${data.queued} still queued` : ""}
          </p>
        </div>
        <LiveBadge mode={mode} settled={settled} />
      </div>

      <ol className="space-y-2">
        {data.stages.map((stage, i) => {
          const widthPct = sent ? Math.max(1.5, (stage.count / sent) * 100) : 1.5;
          const prev = i > 0 ? data.stages[i - 1].count : null;
          const step = prev ? Math.round((stage.count / prev) * 100) : null;
          return (
            <li key={stage.key} className="grid grid-cols-[5.5rem_minmax(0,1fr)_3rem] items-center gap-3 sm:grid-cols-[6rem_minmax(0,1fr)_3.5rem_4.5rem]">
              <div className="text-[13px] font-medium">{stage.label}</div>
              <div className="relative h-7 overflow-hidden rounded-md bg-foreground/[0.04]">
                <div
                  className={cn("flex h-full items-center rounded-md text-xs font-semibold tabular-nums text-white transition-[width] duration-700 ease-out", widthPct > 12 && "px-2.5")}
                  style={{ width: `${widthPct}%`, background: STAGE_COLOR[stage.key] }}
                >
                  {widthPct > 12 && stage.count}
                </div>
                {widthPct <= 12 && (
                  <span
                    className="absolute inset-y-0 flex items-center text-xs font-semibold tabular-nums"
                    style={{ left: `calc(${widthPct}% + 8px)` }}
                  >
                    {stage.count}
                  </span>
                )}
              </div>
              <div className="text-right text-[13px] font-medium tabular-nums">{stage.rateOfSent}%</div>
              <div className={cn("hidden text-right font-mono text-[10.5px] text-muted-foreground sm:block", step === null && "invisible")}>
                {step !== null ? `${step}% of prev` : "—"}
              </div>
            </li>
          );
        })}
      </ol>

      {data.failed > 0 && (
        <div className="flex items-center gap-2 rounded-md border border-destructive/20 bg-destructive/[0.05] px-3 py-2 text-xs text-destructive">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {data.failed} message{data.failed === 1 ? "" : "s"} failed to deliver (terminal, counted as sent)
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 border-t pt-4">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-success/10 text-success">
            <IndianRupee className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="eyebrow">Attributed revenue</div>
            <div className="text-lg font-semibold tabular-nums">{inr(data.attributedRevenue)}</div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <ShoppingBag className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="eyebrow">Attributed orders</div>
            <div className="text-lg font-semibold tabular-nums">{data.attributedOrders}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
