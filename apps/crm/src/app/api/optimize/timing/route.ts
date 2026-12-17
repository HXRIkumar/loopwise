import { NextResponse } from "next/server";
import { getSendWindow } from "@/lib/optimize/timing-data";
import { PERSONAS } from "@/lib/display";
import type { Persona } from "@prisma/client";
import { apiRoute } from "@/lib/http/api";

// Send-time recommendation (Item 8) — advisory, grounded in real engagement timestamps. Optional
// ?persona= scopes it to one segment. Reuses the pure bestSendWindow + the CommunicationEvent log.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handleGET(req: Request) {
  const p = new URL(req.url).searchParams.get("persona");
  const persona = p && (PERSONAS as string[]).includes(p) ? (p as Persona) : undefined;
  try {
    return NextResponse.json(await getSendWindow(persona));
  } catch {
    return NextResponse.json({ error: "could not compute send window" }, { status: 503 });
  }
}

export const GET = apiRoute(handleGET);
