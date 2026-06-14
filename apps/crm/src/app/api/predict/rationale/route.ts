import { NextResponse } from "next/server";
import { z } from "zod";
import { getProvider } from "@/lib/llm";

// Optional LLM layer for Item 5: the LLM only *phrases* a one-line rationale from the heuristic's
// already-computed band + reasons. It never invents the score (that's lib/predict/score.ts). Reuses
// the existing provider (getProvider().runTurn) — no new SDK/key. Degrades to the heuristic text on
// any failure, so a missing key / offline network never breaks the page.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const Body = z.object({
  name: z.string().min(1).max(80),
  churnBand: z.enum(["low", "medium", "high"]),
  purchaseLikelihood: z.number().min(0).max(1),
  reasons: z.array(z.string().max(200)).max(8),
});

const SYSTEM = [
  "You are Loop, a marketing analyst for StyleArc, an Indian D2C fashion brand.",
  "Given a customer's PRE-COMPUTED churn-risk band and the factual reasons behind it, write ONE short",
  "sentence (max 28 words) a marketer can act on. Use ONLY the facts provided — never invent numbers,",
  "dates, products, or a different risk level. No preamble, no quotes. Plain, direct, on-brand.",
].join(" ");

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid input" }, { status: 400 });
  const { name, churnBand, purchaseLikelihood, reasons } = parsed.data;

  const fallback = reasons.join(" "); // the deterministic, always-correct rationale
  const user = [
    `Customer: ${name}.`,
    `Churn risk: ${churnBand}. Purchase likelihood: ${Math.round(purchaseLikelihood * 100)}%.`,
    `Reasons (facts): ${reasons.map((r) => `• ${r}`).join(" ")}`,
    "Write the one-sentence rationale.",
  ].join(" ");

  try {
    const turn = await getProvider().runTurn({
      system: SYSTEM,
      messages: [{ role: "user", content: user }],
      tools: [],
    });
    const text = (turn.text ?? "").trim();
    return NextResponse.json({ rationale: text || fallback, source: text ? "llm" : "heuristic" });
  } catch {
    // No key / offline / provider error → return the heuristic text, clearly marked.
    return NextResponse.json({ rationale: fallback, source: "heuristic" });
  }
}
