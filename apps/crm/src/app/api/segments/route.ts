import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { SegmentFilterSchema } from "@/lib/segment";
import { getSession } from "@/lib/session";
import { getScope } from "@/lib/scope";

// Saved segments (Part 5). Reuses the existing Segment model — filterJson is the same re-resolvable
// SegmentFilter the builder + agent use. Scoped: a marketer's segments carry + are listed for their
// branch; admin sees all. Human-created; nothing is sent.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CreateBody = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(800).optional(),
  filter: SegmentFilterSchema,
});

export async function GET() {
  const scope = getScope(await getSession());
  const segments = await prisma.segment.findMany({ orderBy: { createdAt: "desc" } });
  const visible = segments.filter((s) => {
    if (scope.role === "admin") return true;
    const f = SegmentFilterSchema.safeParse(s.filterJson);
    return f.success && f.data.branch === scope.branch;
  });
  return NextResponse.json({
    segments: visible.map((s) => ({ id: s.id, name: s.name, description: s.description, filter: s.filterJson })),
  });
}

export async function POST(req: Request) {
  const parsed = CreateBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid segment" }, { status: 400 });

  const scope = getScope(await getSession());
  const filter = { ...parsed.data.filter };
  // A marketer can only save within their own branch — force it server-side (can't save cross-branch).
  if (scope.role === "marketer" && scope.branch) filter.branch = scope.branch;

  // Dedupe on name (case-insensitive), within scope so two branches can reuse a name.
  const clash = await prisma.segment.findFirst({
    where: { name: { equals: parsed.data.name, mode: "insensitive" } },
    select: { id: true, filterJson: true },
  });
  if (clash) {
    const f = SegmentFilterSchema.safeParse(clash.filterJson);
    const sameScope = scope.role === "admin" || (f.success && f.data.branch === scope.branch);
    if (sameScope) {
      return NextResponse.json({ error: `A segment named “${parsed.data.name}” already exists.` }, { status: 409 });
    }
  }

  const created = await prisma.segment.create({
    data: { name: parsed.data.name, description: parsed.data.description ?? null, filterJson: filter },
    select: { id: true, name: true },
  });
  return NextResponse.json({ id: created.id, name: created.name }, { status: 201 });
}
