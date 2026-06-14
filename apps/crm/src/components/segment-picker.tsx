"use client";

import { useEffect, useState } from "react";
import { Bookmark } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { SegmentFilter } from "@/lib/segment";

type Saved = { id: string; name: string; description?: string | null; filter: SegmentFilter };

/** Part 5: pick a saved segment in the campaign builder → applies its filter to the form. Loads the
 *  scoped segment list (GET /api/segments). Hidden when none exist yet (async fetch → lint-safe). */
export function SegmentPicker({ onApply }: { onApply: (filter: SegmentFilter, name: string) => void }) {
  const [segments, setSegments] = useState<Saved[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/segments")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => !cancelled && setSegments(d.segments ?? []))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (segments.length === 0) return null;

  return (
    <div className="space-y-1.5">
      <Label className="flex items-center gap-1.5">
        <Bookmark className="h-3.5 w-3.5 text-primary" /> Apply a saved segment
      </Label>
      <Select
        onValueChange={(id) => {
          const s = segments.find((x) => x.id === id);
          if (s) onApply(s.filter, s.name);
        }}
      >
        <SelectTrigger className="w-full">
          <SelectValue placeholder="Saved segments (from search)…" />
        </SelectTrigger>
        <SelectContent>
          {segments.map((s) => (
            <SelectItem key={s.id} value={s.id}>
              {s.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
