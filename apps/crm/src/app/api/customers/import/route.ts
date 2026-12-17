import { NextResponse } from "next/server";
import { z } from "zod";
import { validateRows } from "@/lib/customers/import";
import { createCustomersBulk } from "@/lib/customers/create";
import { getSession } from "@/lib/session";
import { getDataScope } from "@/lib/scope";
import { apiRoute } from "@/lib/http/api";
import { withIdempotency } from "@/lib/http/idempotency";

type RouteCtx = object;

// Bulk CSV import (Part 2). The client parses + previews; this re-validates the raw rows server-side
// (trust boundary), dedupes vs the DB, and bulk-creates in bounded batches. Never crashes on bad input.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_ROWS = 5000;
const Body = z.object({ rows: z.array(z.record(z.string(), z.unknown())).max(MAX_ROWS) });

async function handlePOST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "expected { rows: [...] }" }, { status: 400 });

  const { valid, errors } = validateRows(parsed.data.rows);
  const scope = getDataScope(await getSession());
  try {
    const { created, skippedExisting, branchPersisted } = await createCustomersBulk(valid, scope.userId);
    return NextResponse.json({
      received: parsed.data.rows.length,
      created,
      skippedExisting,
      invalid: errors.length,
      errors: errors.slice(0, 50),
      branchPersisted,
    });
  } catch {
    return NextResponse.json({ error: "import failed while creating customers" }, { status: 500 });
  }
}

// Idempotency-Key aware: a retried POST with the same key replays the first response instead of acting twice.
export const POST = apiRoute<RouteCtx>((req) =>
  withIdempotency(req, `POST ${new URL(req.url).pathname}`, (r) => handlePOST(r))
);
