import { z } from "zod";
import { randomUUID } from "node:crypto";
import { runAgent } from "@/lib/agent/agent";
import { getSession } from "@/lib/session";
import { checkAgentLimits } from "@/lib/agent/limits";
import type { AgentEvent } from "@/lib/agent/trace";
import { apiRoute } from "@/lib/http/api";

// Streams the Agent Activity Trace as Server-Sent Events: step + reasoning + retry events arrive
// LIVE as the loop runs, then a terminal `final` event carries the reply + proposal card data.
// nodejs runtime (Prisma + AsyncLocalStorage trace bus); maxDuration bounds the run (Vercel guard,
// no-op on a persistent host like Render). The loop is also bounded by MAX_TURNS.
export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const Body = z.object({
  prompt: z.string().min(1).max(2000),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string() }))
    .max(40)
    .optional(),
  // sealed conversation state from the previous response (summary + earlier tool evidence)
  state: z.string().max(16_000).optional().nullable(),
});

async function handlePOST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return new Response(JSON.stringify({ error: "validation failed" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }

  // who is asking: the session user owns anything the agent proposes
  const session = await getSession();
  const requestId = req.headers.get("x-request-id") ?? randomUUID();
  // employees only see (and target) the customers they own; admins see everyone
  const ctx = {
    userId: session?.userId ?? null,
    restrictToOwnerId: session?.role === "EMPLOYEE" ? session.userId : null,
    canWriteTeamMemory: session?.role === "ADMIN",
    requestId,
  };

  // per-user burst limit + daily spend cap, from the AgentRun ledger
  const limit = await checkAgentLimits(ctx.userId);
  if (!limit.ok) {
    return new Response(JSON.stringify({ error: limit.message, code: limit.code, requestId }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(limit.retryAfterSeconds) },
    });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      try {
        // forward every step/reasoning/retry event the moment it happens
        const result = await runAgent(parsed.data, { emit: (e: AgentEvent) => send(e.type, e), ctx });
        // then the terminal payload: final reply + the proposal card data + the persisted run id
        send("final", {
          type: "final",
          finalText: result.finalText,
          proposedCampaign: result.proposedCampaign,
          provider: result.provider,
          turns: result.turns,
          hitTurnLimit: result.hitTurnLimit,
          runId: result.runId ?? null,
          error: result.error ?? null,
          requestId: result.requestId,
          metrics: result.metrics ?? null,
          verification: result.verification ?? null,
          memories: result.memories ?? [],
          state: result.state ?? null,
          foldedTurns: result.foldedTurns ?? 0,
        });
      } catch (e) {
        // runAgent already degrades gracefully; this only catches truly unexpected stream errors
        send("error", { type: "error", message: e instanceof Error ? e.message : "agent failed" });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no", // defeat proxy buffering so steps actually arrive live
      "x-request-id": requestId,
    },
  });
}

export const POST = apiRoute(handlePOST);
