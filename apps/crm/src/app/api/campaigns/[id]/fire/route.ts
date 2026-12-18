import { NextResponse } from "next/server";
import { DISPATCH_CLAIM_TTL_MS, fireCampaign } from "@/lib/campaigns";
import { apiRoute } from "@/lib/http/api";
import { requireAccess } from "@/lib/scope-guard";
import { withIdempotency } from "@/lib/http/idempotency";

type RouteCtx = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// allow headroom for waking a cold (sleeping) channel service before the batch dispatch
export const maxDuration = 60;

const REASON: Record<string, { status: number; message: string }> = {
  NOT_FOUND: { status: 404, message: "campaign not found" },
  NOT_FIREABLE: { status: 409, message: "campaign must be approved before firing" },
  EMPTY_AUDIENCE: { status: 409, message: "segment matched no customers" },
  // another fire is mid-dispatch; nothing was sent by this request and the status is unchanged
  IN_PROGRESS: {
    status: 409,
    message:
      "this campaign is already being sent — refresh in a few seconds. If that send was interrupted, " +
      `you can fire again in about ${Math.round(DISPATCH_CLAIM_TTL_MS / 60_000)} minutes and only the unsent messages go out.`,
  },
  // 503 = transient: rows are persisted, campaign is still re-fireable; just try again shortly.
  DISPATCH_FAILED: {
    status: 503,
    message: "the delivery service didn't take every message (it may be waking up). Nothing is lost: fire again and only unsent messages go out",
  },
};

async function handlePOST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAccess("campaign", id);
  const result = await fireCampaign(id);
  if (!result.ok) {
    const r = REASON[result.code];
    return NextResponse.json({ error: r.message }, { status: r.status });
  }
  return NextResponse.json({ ok: true, fired: result.fired, status: "SENDING" });
}

// Idempotency-Key aware: a retried POST with the same key replays the first response instead of acting twice.
export const POST = apiRoute<RouteCtx>((req, ctx) =>
  withIdempotency(req, `POST ${new URL(req.url).pathname}`, (r) => handlePOST(r, ctx))
);
