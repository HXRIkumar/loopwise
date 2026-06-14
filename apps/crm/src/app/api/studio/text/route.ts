import { NextResponse } from "next/server";
import { z } from "zod";
import { getProvider } from "@/lib/llm";
import { PERSONA_LABEL, CHANNEL_LABEL } from "@/lib/display";
import type { Persona, Channel } from "@prisma/client";

// Content Studio "Generate Text" — produces on-brand copy from the instruction + channel + audience
// using the SAME LLM provider the agent loop uses (getProvider().runTurn). No new provider, no forked
// LLM logic; lib/agent/* is untouched. (Replaces the deterministic draft_message template, which
// ignored the instruction text.)
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const BriefSchema = z.object({
  channel: z.enum(["WHATSAPP", "RCS", "SMS", "EMAIL"]),
  persona: z.string().optional(),
  instruction: z.string().max(400).optional(),
});

const SYSTEM = [
  "You are StyleArc's senior brand copywriter. StyleArc is a mid-market Indian D2C fashion label:",
  "warm, stylish, premium but approachable, never pushy.",
  "Write ONE marketing message — not a list, no preamble, no surrounding quotes.",
  "Use {name} for the customer's first name and {offer} for any promo (e.g. 20% off).",
  "Keep it concise and natural for the given channel (1–2 sentences). Output only the message text.",
].join(" ");

export async function POST(req: Request) {
  const parsed = BriefSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid brief", issues: parsed.error.flatten() }, { status: 400 });
  }
  const { channel, persona, instruction } = parsed.data;
  const channelLabel = CHANNEL_LABEL[channel as Channel] ?? channel;
  const personaLabel = persona ? (PERSONA_LABEL[persona as Persona] ?? persona) : null;

  // The instruction is the creative brief; if blank, fall back to channel + audience alone.
  const brief = [
    `Channel: ${channelLabel}.`,
    personaLabel ? `Audience: ${personaLabel} customers.` : "Audience: all StyleArc customers.",
    instruction?.trim()
      ? `Brief: ${instruction.trim()}`
      : `Brief: write an on-brand ${channelLabel} message${personaLabel ? ` for ${personaLabel} customers` : ""}.`,
  ].join(" ");

  try {
    const turn = await getProvider().runTurn({
      system: SYSTEM,
      messages: [{ role: "user", content: brief }],
      tools: [],
    });
    const text = (turn.text ?? "").trim();
    if (!text) {
      return NextResponse.json({ error: "the model returned no copy — try again" }, { status: 502 });
    }
    return NextResponse.json({ messageTemplate: text });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "copy generation failed" },
      { status: 503 }
    );
  }
}
