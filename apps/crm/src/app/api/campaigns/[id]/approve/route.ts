import { NextResponse } from "next/server";
import { approveCampaign } from "@/lib/campaigns";
import { apiRoute } from "@/lib/http/api";
import { requireAccess } from "@/lib/scope-guard";
import { withIdempotency } from "@/lib/http/idempotency";
import { recordApprovalMemory } from "@/lib/memory/outcomes";
import { getSession } from "@/lib/session";

type RouteCtx = { params: Promise<{ id: string }> };

export const dynamic = "force-dynamic";

async function handlePOST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAccess("campaign", id);
  const ok = await approveCampaign(id);
  if (!ok) {
    return NextResponse.json({ error: "campaign not in PROPOSED state" }, { status: 409 });
  }
  // the agent learns this marketer's choices across conversations (never blocks the approval)
  const session = await getSession();
  await recordApprovalMemory(id, session?.userId ?? null);
  return NextResponse.json({ ok: true, status: "APPROVED" });
}

// Idempotency-Key aware: a retried POST with the same key replays the first response instead of acting twice.
export const POST = apiRoute<RouteCtx>((req, ctx) =>
  withIdempotency(req, `POST ${new URL(req.url).pathname}`, (r) => handlePOST(r, ctx))
);
