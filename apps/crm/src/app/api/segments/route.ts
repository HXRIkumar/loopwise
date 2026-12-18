import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { SegmentFilterSchema } from "@/lib/segment";
import { apiRoute } from "@/lib/http/api";
import { withIdempotency } from "@/lib/http/idempotency";

type RouteCtx = object;

// Saved segments (Part 5). Reuses the existing Segment model — filterJson is the same re-resolvable
// SegmentFilter the builder + agent use. Human-created; nothing is sent. (Branch scoping was removed
// with the move to real auth/ownership; per-owner segment scoping can be layered in Part C.)
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CreateBody = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(800).optional(),
  filter: SegmentFilterSchema,
});

async function handleGET() {
  const segments = await prisma.segment.findMany({ orderBy: { createdAt: "desc" } });
  return NextResponse.json({
    segments: segments.map((s) => ({ id: s.id, name: s.name, description: s.description, filter: s.filterJson })),
  });
}

async function handlePOST(req: Request) {
  const parsed = CreateBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid segment" }, { status: 400 });

  // Dedupe on name (case-insensitive).
  const clash = await prisma.segment.findFirst({
    where: { name: { equals: parsed.data.name, mode: "insensitive" } },
    select: { id: true },
  });
  if (clash) {
    return NextResponse.json({ error: `A segment named “${parsed.data.name}” already exists.` }, { status: 409 });
  }

  const created = await prisma.segment.create({
    data: { name: parsed.data.name, description: parsed.data.description ?? null, filterJson: parsed.data.filter },
    select: { id: true, name: true },
  });
  return NextResponse.json({ id: created.id, name: created.name }, { status: 201 });
}

export const GET = apiRoute(handleGET);
// Idempotency-Key aware: a retried POST with the same key replays the first response instead of acting twice.
export const POST = apiRoute<RouteCtx>((req) =>
  withIdempotency(req, `POST ${new URL(req.url).pathname}`, (r) => handlePOST(r))
);
