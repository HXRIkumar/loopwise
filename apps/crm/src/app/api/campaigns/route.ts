import { NextResponse } from "next/server";
import { z } from "zod";
import { createCampaign } from "@/lib/campaigns";
import { SegmentFilterSchema, applyOwnerScope } from "@/lib/segment";
import { getSession } from "@/lib/session";
import { apiRoute } from "@/lib/http/api";
import { withIdempotency } from "@/lib/http/idempotency";

type RouteCtx = object;

export const dynamic = "force-dynamic";

const Body = z.object({
  name: z.string().min(1).max(120),
  goal: z.string().min(1).max(300),
  filter: SegmentFilterSchema,
  messageTemplate: z.string().min(1).max(1000),
  offer: z.string().max(200).optional().nullable(),
  channel: z.enum(["WHATSAPP", "SMS", "EMAIL", "RCS"]),
});

async function handlePOST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "validation failed", issues: parsed.error.flatten() }, { status: 400 });
  }
  const session = await getSession();
  // an employee's campaign can only ever target the customers they own (the client can't widen it)
  const restrict = session?.role === "EMPLOYEE" ? session.userId : null;
  const campaign = await createCampaign({
    ...parsed.data,
    filter: applyOwnerScope(parsed.data.filter, restrict),
    ownerId: session?.userId ?? null,
  });
  return NextResponse.json({ id: campaign.id, status: campaign.status }, { status: 201 });
}

// Idempotency-Key aware: a retried POST with the same key replays the first response instead of acting twice.
export const POST = apiRoute<RouteCtx>((req) =>
  withIdempotency(req, `POST ${new URL(req.url).pathname}`, (r) => handlePOST(r))
);
