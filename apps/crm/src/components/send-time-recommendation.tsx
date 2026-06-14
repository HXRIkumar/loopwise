"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import type { Persona } from "@prisma/client";
import type { SendWindow } from "@/lib/optimize/timing";

/**
 * Send-time recommendation (Item 8) — advisory, in the manual builder, beside the channel pick.
 * Fetches /api/optimize/timing (persona-scoped when a single persona is selected) and shows the
 * window derived from REAL engagement timestamps. Honest about confidence; fails quiet. The parent
 * keys this by persona, so a persona change remounts it (fresh fetch) — the effect only does the
 * async fetch (setState in the .then, never synchronously), so it doesn't trip the hooks lint rule.
 */
export function SendTimeRecommendation({ persona }: { persona?: Persona }) {
  const [data, setData] = useState<SendWindow | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const qs = persona ? `?persona=${persona}` : "";
    fetch(`/api/optimize/timing${qs}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: SendWindow) => !cancelled && setData(d))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [persona]);

  if (failed || !data) return null; // advisory; quiet while loading / on failure

  return (
    <div className="rounded-lg border border-primary/30 bg-primary/[0.03] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
          <Clock className="h-3.5 w-3.5" /> Best time to send
        </span>
        {data.confidence === "none" ? (
          <span className="text-xs text-muted-foreground">learning — not enough data yet</span>
        ) : (
          <>
            <span className="font-medium capitalize">{data.label}</span>
            {data.confidence === "low" && (
              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                limited data
              </span>
            )}
          </>
        )}
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{data.reason}</p>
    </div>
  );
}
