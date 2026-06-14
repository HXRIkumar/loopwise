"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, Loader2, Check, ArrowUpRight } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { SearchFilter } from "@/lib/search/filter";
import {
  searchToSegmentFilter,
  suggestSegmentName,
  buildSegmentDescription,
} from "@/lib/segments/from-search";

/** Part 5: turn an NLP search into a saved Segment (existing model). Prefills the name from the query
 *  and stores the original query + interpreted filter (+ any tag/score intent) in the description. The
 *  server scopes it to the marketer's branch. Reusable in /campaigns/new + the agent flow afterwards. */
export function SaveSegmentDialog({
  query,
  interpreted,
  filter,
  count,
}: {
  query: string;
  interpreted: string;
  filter: SearchFilter;
  count: number;
}) {
  const { segmentFilter, unmapped } = searchToSegmentFilter(filter);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(suggestSegmentName(query));
  const [description, setDescription] = useState(buildSegmentDescription(query, interpreted, unmapped));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/segments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: name.trim(), description, filter: segmentFilter }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(j.error ?? "Couldn't save the segment.");
        return;
      }
      setSavedId(j.id ?? "ok");
    } catch {
      setError("Network error — try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setSavedId(null); setError(null); } }}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <Plus className="h-3.5 w-3.5" /> Save as segment
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save {count} customer{count === 1 ? "" : "s"} as a segment</DialogTitle>
          <DialogDescription>Reusable in the campaign builder and the Loop agent.</DialogDescription>
        </DialogHeader>

        {savedId ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-medium text-success">
              <Check className="h-4 w-4" /> Segment saved.
            </div>
            <p className="text-sm text-muted-foreground">Interpreted as: {interpreted}.</p>
            <Button asChild size="sm" variant="outline" className="w-fit">
              <Link href="/campaigns/new">
                Use in a campaign <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="seg-name">Name</Label>
              <Input id="seg-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="seg-desc">Description</Label>
              <Textarea id="seg-desc" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            {unmapped.length > 0 && (
              <p className="rounded-md border border-primary/20 bg-primary/[0.04] px-2.5 py-2 text-[11px] text-muted-foreground">
                The segment re-resolves on persona/value/recency; tag &amp; score constraints ({unmapped.join("; ")})
                are recorded in the description for context.
              </p>
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
            <div className="flex justify-end">
              <Button onClick={save} disabled={busy || !name.trim()}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Save segment
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
