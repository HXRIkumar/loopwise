import { NextResponse } from "next/server";
import { SegmentFilterSchema, previewSegment } from "@/lib/segment";
import { apiRoute } from "@/lib/http/api";

export const dynamic = "force-dynamic";

async function handlePOST(req: Request) {
  const parsed = SegmentFilterSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid filter", issues: parsed.error.flatten() }, { status: 400 });
  }
  const preview = await previewSegment(parsed.data);
  return NextResponse.json(preview);
}

export const POST = apiRoute(handlePOST);
