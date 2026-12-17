import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SESSION_COOKIE } from "@/lib/auth";
import { apiRoute } from "@/lib/http/api";

// Clears the session cookie (Item 10). Next page request hits the gate → /login.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handlePOST() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  return NextResponse.json({ ok: true });
}

export const POST = apiRoute(handlePOST);
