import { NextResponse } from "next/server";
import { getCampaignLearnings } from "@/lib/learnings-data";
import { apiRoute } from "@/lib/http/api";

// Same aggregation the get_campaign_learnings tool uses → the panel can never disagree with the agent.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function handleGET() {
  const learnings = await getCampaignLearnings();
  return NextResponse.json(learnings);
}

export const GET = apiRoute(handleGET);
