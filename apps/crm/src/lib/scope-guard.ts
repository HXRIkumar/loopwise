/**
 * Per-record access for detail pages and per-id API routes. Server only (it reads the database);
 * the pure rules live in ./scope.ts, which client components also import.
 *
 * Lists were already scoped, but a detail page or a per-id route took any id: an employee could
 * open, approve or fire another employee's campaign by URL. Out-of-scope reads as "not found", so
 * ids reveal nothing.
 */
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { getDataScope } from "@/lib/scope";
import { ApiError } from "@/lib/http/api";

export async function canAccess(model: "campaign" | "customer", id: string): Promise<boolean> {
  const scope = getDataScope(await getSession());
  if (scope.isAdmin) return true;
  if (!scope.userId) return false;
  try {
    // ownerId is omitted from default reads (additive column), so select it explicitly
    const row =
      model === "campaign"
        ? await prisma.campaign.findUnique({ where: { id }, select: { ownerId: true } })
        : await prisma.customer.findUnique({ where: { id }, select: { ownerId: true } });
    return !!row && scope.matches(row);
  } catch {
    return false; // column not migrated yet: employees see nothing, as the lists already do
  }
}

/** For API routes: 404 unless the session may act on this record. */
export async function requireAccess(model: "campaign" | "customer", id: string): Promise<void> {
  if (!(await canAccess(model, id))) throw new ApiError(404, "not_found", `${model} not found`);
}
