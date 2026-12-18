import { NextResponse } from "next/server";
import { z } from "zod";
import { getProvider } from "@/lib/llm";
import { PERSONA_LABEL, CHANNEL_LABEL, PERSONAS } from "@/lib/display";
import { getSegmentContext, contextBrief } from "@/lib/personalize/context";
import type { Persona, Channel } from "@prisma/client";
import { apiRoute } from "@/lib/http/api";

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
  // Item 8: when true (and a valid persona is given), weave in real CRM context for this segment.
  personalize: z.boolean().optional(),
});

const SYSTEM = [
  "You are StyleArc's senior brand copywriter. StyleArc is a mid-market Indian D2C fashion label:",
  "warm, stylish, premium but approachable, never pushy.",
  "Write ONE marketing message — not a list, no preamble, no surrounding quotes.",
  "Use {name} for the customer's first name and {offer} for any promo (e.g. 20% off).",
  "Keep it concise and natural for the given channel (1–2 sentences). Output only the message text.",
].join(" ");

async function handlePOST(req: Request) {
  const parsed = BriefSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid brief", issues: parsed.error.flatten() }, { status: 400 });
  }
  const { channel, persona, instruction, personalize } = parsed.data;
  const channelLabel = CHANNEL_LABEL[channel as Channel] ?? channel;
  const personaLabel = persona ? (PERSONA_LABEL[persona as Persona] ?? persona) : null;

  // Item 8: pull real segment context when asked (and the persona is valid). The injected context is
  // returned to the UI so it's transparent; if the lookup fails, we just skip it (never block copy).
  const validPersona = persona && (PERSONAS as string[]).includes(persona) ? (persona as Persona) : undefined;
  let injectedContext: Awaited<ReturnType<typeof getSegmentContext>> | null = null;
  let personalizeBrief = "";
  if (personalize && validPersona) {
    try {
      injectedContext = await getSegmentContext(validPersona);
      personalizeBrief = contextBrief(injectedContext);
    } catch {
      injectedContext = null;
    }
  }

  // The instruction is the creative brief; if blank, fall back to channel + audience alone.
  const brief = [
    `Channel: ${channelLabel}.`,
    personaLabel ? `Audience: ${personaLabel} customers.` : "Audience: all StyleArc customers.",
    instruction?.trim()
      ? `Brief: ${instruction.trim()}`
      : `Brief: write an on-brand ${channelLabel} message${personaLabel ? ` for ${personaLabel} customers` : ""}.`,
    personalizeBrief,
  ]
    .filter(Boolean)
    .join(" ");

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
    return NextResponse.json({ messageTemplate: text, injectedContext });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "copy generation failed" },
      { status: 503 }
    );
  }
}

export const POST = apiRoute(handlePOST);
