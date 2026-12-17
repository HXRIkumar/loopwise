import { NextResponse } from "next/server";
import { parseCustomerRow } from "@/lib/customers/import";
import { createCustomer, isDuplicateEmail } from "@/lib/customers/create";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { getDataScope } from "@/lib/scope";
import { apiRoute } from "@/lib/http/api";
import { withIdempotency } from "@/lib/http/idempotency";

type RouteCtx = object;

// Add a single customer (Part 2/C). Validates with the shared Zod schema, dedupes on email, creates
// it OWNED by the signed-in user (Part C). Human-initiated; nothing automated.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handlePOST(req: Request) {
  const parsed = parseCustomerRow(((await req.json().catch(() => ({}))) as Record<string, unknown>) ?? {});
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  // The creating user owns the new customer (admin-created rows are owned by the admin).
  const scope = getDataScope(await getSession());

  // Clear, friendly dedupe (the unique constraint is the real guard against races).
  const exists = await prisma.customer.findUnique({ where: { email: parsed.data.email }, select: { id: true } });
  if (exists) {
    return NextResponse.json({ error: `A customer with ${parsed.data.email} already exists.` }, { status: 409 });
  }

  try {
    const { id, branchPersisted } = await createCustomer(parsed.data, scope.userId);
    return NextResponse.json({ id, branchPersisted }, { status: 201 });
  } catch (e) {
    if (isDuplicateEmail(e)) {
      return NextResponse.json({ error: `A customer with ${parsed.data.email} already exists.` }, { status: 409 });
    }
    return NextResponse.json({ error: "could not create customer" }, { status: 500 });
  }
}

// Idempotency-Key aware: a retried POST with the same key replays the first response instead of acting twice.
export const POST = apiRoute<RouteCtx>((req) =>
  withIdempotency(req, `POST ${new URL(req.url).pathname}`, (r) => handlePOST(r))
);
