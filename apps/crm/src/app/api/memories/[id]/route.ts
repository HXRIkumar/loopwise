import { apiRoute, ApiError } from "@/lib/http/api";
import { deleteMemory } from "@/lib/memory/memory";
import { getSession } from "@/lib/session";

export const dynamic = "force-dynamic";

type RouteCtx = { params: Promise<{ id: string }> };

/** Forget one memory: your own, or (admins) a brand-wide one. Anything else is "not found". */
async function handleDELETE(_req: Request, { params }: RouteCtx) {
  const session = await getSession();
  if (!session) throw new ApiError(401, "unauthenticated", "sign in required");
  const { id } = await params;
  const deleted = await deleteMemory(id, { userId: session.userId, isAdmin: session.role === "ADMIN" });
  if (!deleted) throw new ApiError(404, "not_found", "memory not found");
  return Response.json({ ok: true });
}

export const DELETE = apiRoute<RouteCtx>((req, ctx) => handleDELETE(req, ctx));
