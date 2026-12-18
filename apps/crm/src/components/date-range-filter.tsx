"use client";

import { useState } from "react";
import { CalendarRange } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Preset date-range filter (C4) as a segmented control — wired to real filtering, works cleanly at
 * 390px. Presets per spec: Last 7 / 14 / 30 days, This month, plus All time.
 */
export type DateRange = { from: Date | null; to: Date | null };

const PRESETS = [
  { key: "all", label: "All time" },
  { key: "7", label: "7 days" },
  { key: "14", label: "14 days" },
  { key: "30", label: "30 days" },
  { key: "month", label: "This month" },
];

function computeRange(key: string): DateRange {
  if (key === "all") return { from: null, to: null };
  const end = new Date();
  if (key === "month") {
    return { from: new Date(end.getFullYear(), end.getMonth(), 1), to: end };
  }
  return { from: new Date(end.getTime() - Number(key) * 86_400_000), to: end };
}

export function DateRangeFilter({ onChange }: { onChange: (range: DateRange) => void }) {
  const [active, setActive] = useState("all");
  return (
    <div className="flex items-center gap-2">
      <CalendarRange className="hidden h-4 w-4 text-muted-foreground sm:block" aria-hidden />
      <div
        role="group"
        aria-label="Created"
        className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border bg-muted/70 p-0.5"
      >
        {PRESETS.map((p) => (
          <button
            key={p.key}
            type="button"
            aria-pressed={active === p.key}
            onClick={() => {
              setActive(p.key);
              onChange(computeRange(p.key));
            }}
            className={cn(
              "h-7 shrink-0 whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition-[color,background-color,box-shadow]",
              active === p.key
                ? "bg-card text-foreground shadow-xs ring-1 ring-border"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
}
