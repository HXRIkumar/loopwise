import { NextResponse } from "next/server";
import { parseCustomerRow } from "@/lib/customers/import";
import { createCustomer, isDuplicateEmail } from "@/lib/customers/create";
import { prisma } from "@/lib/prisma";

// Add a single customer (Part 2). Validates with the shared Zod schema, dedupes on email (clear
// error), creates via the existing Prisma client. Branch persists once the migration is applied
// (resilient otherwise). Human-initiated; nothing automated.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const parsed = parseCustomerRow(((await req.json().catch(() => ({}))) as Record<string, unknown>) ?? {});
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  // Clear, friendly dedupe (the unique constraint is the real guard against races).
  const exists = await prisma.customer.findUnique({ where: { email: parsed.data.email }, select: { id: true } });
  if (exists) {
    return NextResponse.json({ error: `A customer with ${parsed.data.email} already exists.` }, { status: 409 });
  }

  try {
    const { id, branchPersisted } = await createCustomer(parsed.data);
    return NextResponse.json({ id, branchPersisted }, { status: 201 });
  } catch (e) {
    if (isDuplicateEmail(e)) {
      return NextResponse.json({ error: `A customer with ${parsed.data.email} already exists.` }, { status: 409 });
    }
    return NextResponse.json({ error: "could not create customer" }, { status: 500 });
  }
}
