import { NextResponse } from "next/server";
import { getOpportunities } from "@/lib/opportunities-data";
import { apiRoute } from "@/lib/http/api";

// Same source of truth as the dashboard's opportunity cards — DB-grounded, stateful.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handleGET() {
  const opportunities = await getOpportunities();
  return NextResponse.json(opportunities);
}

export const GET = apiRoute(handleGET);
