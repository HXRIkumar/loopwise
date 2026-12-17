"use client";

import { useState } from "react";
import { Sparkles, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

/** After a campaign completes, let Loop summarise the result in natural language (stored as an
 * AgentRun server-side). Falls back to a deterministic summary if the model is unavailable. */
export function CampaignSummary({ campaignId }: { campaignId: string }) {
  const [summary, setSummary] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function run() {
    setLoading(true);
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/summary`, { method: "POST" });
      const d = await res.json();
      setSummary(d.summary ?? "No summary available.");
    } catch {
      setSummary("Couldn't generate a summary right now.");
    } finally {
      setLoading(false);
    }
  }

  if (summary) {
    return (
      <Card className="relative overflow-hidden animate-in fade-in-0 duration-300">
        <span aria-hidden className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-primary via-primary/60 to-transparent" />
        <CardContent className="space-y-2 p-5 sm:p-6">
          <div className="flex items-center gap-2 text-sm font-semibold tracking-[-0.01em]">
            <Sparkles className="h-4 w-4 text-primary" /> Loop&apos;s wrap-up
          </div>
          <p className="text-sm leading-relaxed">{summary}</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Button variant="outline" onClick={run} disabled={loading} className="w-full">
      {loading ? <Loader2 className="animate-spin" /> : <Sparkles />} Ask Loop to summarise results
    </Button>
  );
}
