import { NextResponse } from "next/server";
import { z } from "zod";
import { TOOLS } from "@/lib/agent/tools";

// Content Studio "Generate Text" — REUSES the agent's existing draft_message capability (does not
// fork the LLM/copy logic). draft_message returns an on-brand StyleArc messageTemplate.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const BriefSchema = z.object({
  goal: z.string().min(1).max(300),
  persona: z.string().optional(),
  tone: z.string().max(60).optional(),
  offer: z.string().max(200).optional(),
});

export async function POST(req: Request) {
  const parsed = BriefSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid brief", issues: parsed.error.flatten() }, { status: 400 });
  }
  try {
    const result = (await TOOLS.draft_message.run(parsed.data)) as { messageTemplate: string };
    return NextResponse.json({ messageTemplate: result.messageTemplate });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "copy generation failed" },
      { status: 503 }
    );
  }
}
