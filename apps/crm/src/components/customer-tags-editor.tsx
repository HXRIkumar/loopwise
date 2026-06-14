"use client";

import { useState } from "react";
import { X, Plus, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DERIVED_TAG_SLUGS } from "@/lib/tags/pipeline";

/** Tags on the customer detail: derived chips are read-only (violet); manual chips can be removed (×).
 *  Add writes a manual tag. Persistence needs the Customer.tags migration — until then the API returns
 *  a clear note (never a crash); derived chips always show. */
export function CustomerTagsEditor({ customerId, initialTags }: { customerId: string; initialTags: string[] }) {
  const [tags, setTags] = useState<string[]>(initialTags);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function call(method: "POST" | "DELETE", tag: string) {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`/api/customers/${customerId}/tags`, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tag }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNote(j.error ?? "Couldn't update tags.");
        return;
      }
      setTags(j.tags ?? tags);
      if (method === "POST") setInput("");
    } catch {
      setNote("Network error.");
    } finally {
      setBusy(false);
    }
  }

  function add(e: React.FormEvent) {
    e.preventDefault();
    const t = input.trim().toLowerCase();
    if (!t) return;
    if (DERIVED_TAG_SLUGS.has(t)) {
      setNote("That tag is auto-derived — it's already applied.");
      return;
    }
    if (tags.includes(t)) {
      setInput("");
      return;
    }
    call("POST", t);
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap gap-1.5">
        {tags.map((t) => {
          const derived = DERIVED_TAG_SLUGS.has(t);
          return (
            <span
              key={t}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                derived ? "border-primary/20 bg-primary/[0.06] text-primary" : "border-border bg-muted text-foreground/80"
              )}
            >
              {t}
              {!derived && (
                <button
                  type="button"
                  aria-label={`Remove ${t}`}
                  onClick={() => call("DELETE", t)}
                  disabled={busy}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </span>
          );
        })}
        {tags.length === 0 && <span className="text-xs text-muted-foreground">No tags yet.</span>}
      </div>
      <form onSubmit={add} className="flex items-center gap-2">
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Add a tag…"
          className="h-8 max-w-[200px]"
          disabled={busy}
        />
        <Button type="submit" size="sm" variant="outline" disabled={busy || !input.trim()}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Add
        </Button>
      </form>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}
