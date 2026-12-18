import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DERIVED_TAG_SLUGS } from "@/lib/tags/pipeline";
import { apiRoute } from "@/lib/http/api";
import { requireAccess } from "@/lib/scope-guard";

// Manual tag add/remove. Derived tags are auto-computed (rejected here). Writes need the additive
// Customer.tags migration; until it's applied a write hits Prisma P2022 → a clear 409 (not a 500).
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const Body = z.object({ tag: z.string().trim().min(1).max(40) });

function missingColumn(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2022";
}

async function mutate(id: string, tag: string, op: "add" | "remove") {
  // explicit select opts back in past the global omit; throws P2022 if the column isn't migrated yet
  const row = await prisma.customer.findUnique({ where: { id }, select: { tags: true } });
  if (!row) return { error: "customer not found", status: 404 as const };
  const current = row.tags;
  const next =
    op === "add"
      ? Array.from(new Set([...current, tag]))
      : current.filter((t) => t !== tag);
  await prisma.customer.update({ where: { id }, data: { tags: next } });
  return { tags: next };
}

async function handlePOST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAccess("customer", id);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid tag" }, { status: 400 });
  const tag = parsed.data.tag.toLowerCase();
  if (DERIVED_TAG_SLUGS.has(tag)) {
    return NextResponse.json({ error: "that tag is auto-derived — it's already applied" }, { status: 400 });
  }
  try {
    const res = await mutate(id, tag, "add");
    if ("error" in res) return NextResponse.json({ error: res.error }, { status: res.status });
    return NextResponse.json(res);
  } catch (e) {
    if (missingColumn(e)) {
      return NextResponse.json({ error: "manual tags need the Customer.tags migration (not applied yet)" }, { status: 409 });
    }
    return NextResponse.json({ error: "could not update tags" }, { status: 500 });
  }
}

async function handleDELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAccess("customer", id);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid tag" }, { status: 400 });
  try {
    const res = await mutate(id, parsed.data.tag.toLowerCase(), "remove");
    if ("error" in res) return NextResponse.json({ error: res.error }, { status: res.status });
    return NextResponse.json(res);
  } catch (e) {
    if (missingColumn(e)) {
      return NextResponse.json({ error: "manual tags need the Customer.tags migration (not applied yet)" }, { status: 409 });
    }
    return NextResponse.json({ error: "could not update tags" }, { status: 500 });
  }
}

export const POST = apiRoute(handlePOST);
export const DELETE = apiRoute(handleDELETE);
