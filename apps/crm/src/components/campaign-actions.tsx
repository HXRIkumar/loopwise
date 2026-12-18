"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Send, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChannelWakeNotice } from "@/components/channel-wake-notice";
import type { CampaignStatus } from "@prisma/client";

// If a fire's channel-service wake hasn't answered within this window, surface the cold-start
// notice. A warm service answers in well under this, so the notice only shows on a real wake delay.
const COLD_START_NOTICE_MS = 3000;

export function CampaignActions({ id, status, unsent = 0 }: { id: string; status: CampaignStatus; unsent?: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waking, setWaking] = useState(false);
  // The fire route returns 503 only on the channel cold-start/wake failure (DISPATCH_FAILED) — the
  // rows are persisted and the campaign is still re-fireable, so we offer a friendly "Fire again".
  const [coldStartFailed, setColdStartFailed] = useState(false);
  const coldTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearColdTimer = () => {
    if (coldTimer.current) clearTimeout(coldTimer.current);
    coldTimer.current = null;
  };

  // Defensive: a successful fire unmounts this island (status → SENDING). Don't leave a timer that
  // would set state after unmount.
  useEffect(() => clearColdTimer, []);

  async function act(path: "approve" | "fire") {
    setBusy(true);
    setError(null);
    setColdStartFailed(false);
    // Only a fire reaches the (possibly-asleep) channel service — arm the cold-start notice for it.
    if (path === "fire") {
      coldTimer.current = setTimeout(() => setWaking(true), COLD_START_NOTICE_MS);
    }
    try {
      const res = await fetch(`/api/campaigns/${id}/${path}`, { method: "POST" });
      if (!res.ok) {
        // 503 = the channel cold-start/wake failure only — surface the friendly retry prompt, not a
        // hard error. Any other status is a real error (404/409/etc.) → show the normal message.
        if (path === "fire" && res.status === 503) {
          setColdStartFailed(true);
        } else {
          const j = await res.json().catch(() => ({}));
          setError(j.error ?? "Something went wrong");
        }
      } else {
        router.refresh();
      }
    } catch {
      setError("Network error");
    } finally {
      clearColdTimer();
      setWaking(false);
      setBusy(false);
    }
  }

  const resumable = status === "SENDING" && unsent > 0;
  if (status !== "PROPOSED" && status !== "APPROVED" && !resumable) return null;

  return (
    <div className="flex flex-col items-end gap-1">
      {status === "PROPOSED" ? (
        <Button onClick={() => act("approve")} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Check />} Approve
        </Button>
      ) : resumable ? (
        <>
          <Button onClick={() => act("fire")} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Resume sending
          </Button>
          <span className="max-w-xs text-right text-xs text-muted-foreground">
            {unsent} {unsent === 1 ? "message" : "messages"} didn&apos;t reach the delivery service. Only those go out; nobody gets a message twice.
          </span>
        </>
      ) : (
        <Button onClick={() => act("fire")} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Send />} Fire campaign
        </Button>
      )}
      {error && <span className="text-xs text-destructive">{error}</span>}

      {/* Cold-start/wake failure only (503): friendly retry — the rows are saved, re-firing is safe. */}
      {coldStartFailed && (
        <div
          role="status"
          className="mt-1 w-full max-w-xs rounded-lg border border-primary/30 bg-primary/[0.04] p-3 text-left"
        >
          <div className="flex items-start gap-2">
            <RefreshCw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            <p className="text-xs leading-relaxed text-foreground/80">
              The delivery service didn&apos;t take every message (it may have been waking up). Nothing is lost: tap{" "}
              <strong>Fire again</strong> and only the unsent messages go out.
            </p>
          </div>
          <Button size="sm" className="mt-2 w-full" onClick={() => act("fire")} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Send />} Fire again
          </Button>
        </div>
      )}

      {waking && <ChannelWakeNotice />}
    </div>
  );
}
