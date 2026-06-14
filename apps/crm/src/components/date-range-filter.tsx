"use client";

import { useState } from "react";
import { CalendarRange } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Violet preset date-range filter (C4). Delivered as on-brand preset chips wired to real filtering —
 * the pasted geist `calendar.tsx` popover wasn't integrable (its sibling deps weren't supplied; see
 * BUILD-LOG), so this keeps one cohesive design system and works cleanly at 390px. Presets per spec:
 * Last 7 / 14 / 30 days, This month, plus All time.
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
    <div className="flex flex-wrap items-center gap-1.5">
      <CalendarRange className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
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
            "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
            active === p.key
              ? "border-primary bg-primary/10 text-primary"
              : "text-muted-foreground hover:bg-muted"
          )}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}
