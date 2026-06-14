/**
 * getDataScope (Parts B/C) — the SINGLE source of truth for "what can this session see", server-
 * enforced. PURE (no DB), unit-tested.
 *  - ADMIN: everything.
 *  - EMPLOYEE: only their own data (Part C: ownerId === userId). Part B is the auth-only milestone —
 *    ownerId doesn't exist yet, so employees temporarily see all; Part C narrows `matches`/`where`.
 *  - no session: nothing (middleware blocks pages anyway; this is the safe default).
 * Honesty: role-based ownership over one shared dataset behind real auth.
 */
import type { Role, Session } from "@/lib/auth";

export type DataScope = {
  role: Role | null;
  userId: string | null;
  isAdmin: boolean;
  label: string;
  /** True if this owned row is in scope. Part C narrows the EMPLOYEE case to ownerId === userId. */
  matches: (row: { ownerId?: string | null }) => boolean;
  /** Prisma where-fragment for owned models (Part C): employee → {ownerId}, admin/Part-B → {}. */
  where: () => { ownerId?: string };
};

export function getDataScope(session: Session | null): DataScope {
  if (session?.role === "ADMIN") {
    return { role: "ADMIN", userId: session.userId, isAdmin: true, label: "All customers", matches: () => true, where: () => ({}) };
  }
  if (session?.role === "EMPLOYEE") {
    // Part C will set: matches = (r) => r.ownerId === session.userId; where = () => ({ ownerId: session.userId }).
    return { role: "EMPLOYEE", userId: session.userId, isAdmin: false, label: "My customers", matches: () => true, where: () => ({}) };
  }
  return { role: null, userId: null, isAdmin: false, label: "", matches: () => false, where: () => ({}) };
}

/** Filter a list of rows to the scope (in-memory). Rows may not carry `ownerId` until Part C — the
 *  predicate reads it defensively, so the generic stays unconstrained (avoids a weak-type mismatch). */
export function scopeFilter<T>(scope: DataScope, rows: T[]): T[] {
  return rows.filter((r) => scope.matches(r as { ownerId?: string | null }));
}
