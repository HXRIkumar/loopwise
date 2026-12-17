"use client";

import { useState, useEffect, useRef } from "react";
import { Search, Loader2, X, Sparkles } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { CustomersTable, type CustomerRow } from "@/components/customers-table";
import { SaveSegmentDialog } from "@/components/save-segment-dialog";
import type { SearchFilter } from "@/lib/search/filter";

const EXAMPLES = [
  "dormant high spenders who bought once",
  "VIP customers at churn risk",
  "new customers likely to buy again",
];

type SearchResponse = {
  mode: "structured" | "fallback";
  interpreted: string;
  total: number;
  results: CustomerRow[];
  filter: SearchFilter;
};

/** NLP search (Item 6). Wraps the default customers table: when a search is active it shows the
 *  interpreted filter + matched real customers; otherwise it renders the normal table (children).
 *  The LLM only produces the structured filter — every row shown is a real, matched customer. */
export function SmartSearch({
  children,
  initialQuery,
}: {
  children: React.ReactNode;
  initialQuery?: string;
}) {
  const [query, setQuery] = useState(initialQuery ?? "");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<SearchResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const autoRan = useRef(false);

  const [lastQuery, setLastQuery] = useState("");

  async function run(q: string) {
    const text = q.trim();
    if (!text) return;
    setLastQuery(text);
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/customers/search", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: text }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j) {
        setError(j?.error ?? "Search failed — try again.");
        return;
      }
      setRes(j as SearchResponse);
    } catch {
      setError("Network error — try again.");
    } finally {
      setBusy(false);
    }
  }

  function clear() {
    setRes(null);
    setQuery("");
    setError(null);
  }

  // Part 4: auto-run a search deep-linked from the assistant (/customers?search=…), once. Deferred via
  // a timer so the setState happens in the callback (not synchronously in the effect → hooks-lint-safe).
  useEffect(() => {
    if (!initialQuery || !initialQuery.trim() || autoRan.current) return;
    autoRan.current = true;
    const t = setTimeout(() => run(initialQuery), 0);
    return () => clearTimeout(t);
  }, [initialQuery]);

  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(query);
        }}
        className="space-y-2"
      >
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search in plain English — e.g. “VIP customers at churn risk”"
              className="pl-9"
            />
          </div>
          <Button type="submit" disabled={busy || !query.trim()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            Search
          </Button>
          {res && (
            <Button type="button" variant="ghost" onClick={clear}>
              <X className="h-4 w-4" /> Clear
            </Button>
          )}
        </div>
        {!res && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-muted-foreground">Try:</span>
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => {
                  setQuery(ex);
                  run(ex);
                }}
                className="rounded-full border bg-card px-2.5 py-0.5 text-xs text-foreground/80 shadow-xs transition-colors hover:border-primary/30 hover:text-primary"
              >
                {ex}
              </button>
            ))}
          </div>
        )}
      </form>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {res ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border bg-card px-3 py-2 text-sm">
            <span className="font-medium">{res.total} match{res.total === 1 ? "" : "es"}</span>
            <span className="text-muted-foreground">·</span>
            <span className="text-muted-foreground">
              {res.mode === "structured" ? "Interpreted as:" : "Showing"}{" "}
              <span className="font-medium text-foreground">{res.interpreted}</span>
            </span>
            {res.mode === "fallback" && (
              <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                text search
              </span>
            )}
            {res.mode === "structured" && res.total > 0 && (
              <div className="ml-auto">
                <SaveSegmentDialog
                  query={lastQuery}
                  interpreted={res.interpreted}
                  filter={res.filter}
                  count={res.total}
                />
              </div>
            )}
          </div>
          {res.total === 0 ? (
            <p className="rounded-lg border bg-card p-6 text-center text-sm text-muted-foreground">
              No customers matched. Try rephrasing, or clear to see everyone.
            </p>
          ) : (
            <CustomersTable customers={res.results} />
          )}
        </div>
      ) : (
        children
      )}
    </div>
  );
}
