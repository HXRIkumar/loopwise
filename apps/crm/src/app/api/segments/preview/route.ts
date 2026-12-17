import { NextResponse } from "next/server";
import { SegmentFilterSchema, applyOwnerScope, previewSegment } from "@/lib/segment";
import { getSession } from "@/lib/session";
import { apiRoute } from "@/lib/http/api";

export const dynamic = "force-dynamic";

async function handlePOST(req: Request) {
  const parsed = SegmentFilterSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid filter", issues: parsed.error.flatten() }, { status: 400 });
  }
  const session = await getSession();
  const restrict = session?.role === "EMPLOYEE" ? session.userId : null;
  const preview = await previewSegment(applyOwnerScope(parsed.data, restrict));
  return NextResponse.json(preview);
}

export const POST = apiRoute(handlePOST);
