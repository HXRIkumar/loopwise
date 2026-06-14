"use client";

import { useState } from "react";
import { Sparkles, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ChurnBand } from "@/lib/predict/score";

/** "Explain with Loop" — on click, asks the LLM to PHRASE the heuristic reasons into one sentence
 *  (reuses /api/predict/rationale → getProvider). The score itself stays the heuristic's; if the LLM
 *  is unavailable the API returns the deterministic reason text, so this never fakes or breaks. */
export function RiskRationale({
  name,
  churnBand,
  purchaseLikelihood,
  reasons,
}: {
  name: string;
  churnBand: ChurnBand;
  purchaseLikelihood: number;
  reasons: string[];
}) {
  const [text, setText] = useState<string | null>(null);
  const [source, setSource] = useState<"llm" | "heuristic" | null>(null);
  const [busy, setBusy] = useState(false);

  async function explain() {
    setBusy(true);
    try {
      const res = await fetch("/api/predict/rationale", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, churnBand, purchaseLikelihood, reasons }),
      });
      const j = await res.json().catch(() => ({}));
      setText(j.rationale ?? reasons.join(" "));
      setSource(j.source ?? "heuristic");
    } catch {
      setText(reasons.join(" "));
      setSource("heuristic");
    } finally {
      setBusy(false);
    }
  }

  if (text) {
    return (
      <div className="rounded-lg border border-primary/20 bg-primary/[0.04] p-3">
        <p className="text-sm text-foreground/90">{text}</p>
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          {source === "llm"
            ? "Loop phrased this from the heuristic signals — the risk score itself is the RFM heuristic."
            : "Heuristic rationale (LLM unavailable) — phrased directly from the computed signals."}
        </p>
      </div>
    );
  }

  return (
    <Button type="button" size="sm" variant="outline" onClick={explain} disabled={busy} className="w-fit">
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
      Explain with Loop
    </Button>
  );
}
