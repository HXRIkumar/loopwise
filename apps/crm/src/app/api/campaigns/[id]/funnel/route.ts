import { NextResponse } from "next/server";
import { computeCampaignFunnel } from "@/lib/funnel";
import { apiRoute } from "@/lib/http/api";

export const dynamic = "force-dynamic";

async function handleGET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const funnel = await computeCampaignFunnel(id);
  if (!funnel) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json(funnel);
}

export const GET = apiRoute(handleGET);
