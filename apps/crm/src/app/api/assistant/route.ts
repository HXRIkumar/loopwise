import { NextResponse } from "next/server";
import { z } from "zod";
import { getProvider } from "@/lib/llm";
import { getPageContext } from "@/lib/assistant/page-context";
import { suggestActions, resolveActions } from "@/lib/assistant/actions";
import { apiRoute } from "@/lib/http/api";

// Page-aware assistant (Item 9). With no question → returns just the page context (so the panel can
// show what it can see on open). With a question → answers grounded ONLY in that real context via the
// existing provider. Read-only: the prompt forbids claiming to fire/delete/change anything. Degrades
// to a deterministic facts summary if the LLM is unavailable (never fakes, never breaks the panel).
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const Body = z.object({
  pathname: z.string().min(1).max(200),
  question: z.string().trim().max(300).optional(),
});

async function handlePOST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid input" }, { status: 400 });
  const { pathname, question } = parsed.data;

  const context = await getPageContext(pathname).catch(() => null);
  if (!context) return NextResponse.json({ error: "could not load context" }, { status: 503 });

  // No question → just hand back the context for the panel's "what I can see" view.
  if (!question) return NextResponse.json({ context });

  const system = [
    `You are Loop, StyleArc's in-app marketing assistant. The user is on the "${context.title}" page.`,
    "Answer their question using ONLY these facts about what's on screen; cite the real numbers.",
    "Be concise (2–4 sentences). You may recommend a next action, but you CANNOT send messages, fire",
    "campaigns, delete, or change any data — a human does that in the app. If the question is outside",
    "these facts, say what you can see and point them to the right page.",
    `FACTS:\n- ${context.facts.join("\n- ")}`,
  ].join(" ");

  // Part 4: map the request to the TYPED, safe action set (navigations / form-opens only). The LLM
  // writes the prose; this rule-based mapping guarantees no invented or destructive action.
  const actions = resolveActions(suggestActions(question), question);

  const fallback = `Here's what I can see on the ${context.title} page: ${context.facts.join(" ")}`;
  try {
    const turn = await getProvider().runTurn({
      system,
      messages: [{ role: "user", content: question }],
      tools: [],
    });
    const answer = (turn.text ?? "").trim();
    return NextResponse.json({ context, answer: answer || fallback, source: answer ? "llm" : "heuristic", actions });
  } catch {
    return NextResponse.json({ context, answer: fallback, source: "heuristic", actions });
  }
}

export const POST = apiRoute(handlePOST);
