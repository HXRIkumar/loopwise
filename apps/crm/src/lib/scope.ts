/**
 * Branch scoping (Part 3) — the SINGLE source of truth for "what can this session see". PURE
 * (no DB), unit-tested. Marketers are limited to their branch; admin sees everything. Scoping is by
 * a customer's EFFECTIVE branch (persisted column → else stable derivation, lib/branch.ts), so it
 * works against the real data even before the branch column is backfilled.
 *
 * Honesty: this is role-based scoping over ONE shared dataset behind a session gate — not multi-tenant
 * auth. The numbers are real, filtered by branch.
 */
import { effectiveBranch, type BranchName } from "@/lib/branch";
import type { Session } from "@/lib/auth";

export type Scope = {
  role: "admin" | "marketer";
  branch: BranchName | null; // null for admin (all branches)
  /** True if this customer is in scope. Admin → always; marketer → effective branch matches. */
  matches(customer: { id: string; branch?: string | null }): boolean;
  label: string; // for the UI ("All branches" / "Kolkata branch")
};

/** Build the scope for a session. A null/invalid session defaults to ADMIN (see-all) — non-breaking. */
export function getScope(session: Session | null): Scope {
  if (session && session.role === "marketer") {
    const branch = session.branch;
    return {
      role: "marketer",
      branch,
      matches: (c) => effectiveBranch(c) === branch,
      label: `${branch} branch`,
    };
  }
  return {
    role: "admin",
    branch: null,
    matches: () => true,
    label: "All branches",
  };
}

/** Convenience: filter a list of branch-bearing rows to the scope. */
export function scopeFilter<T extends { id: string; branch?: string | null }>(scope: Scope, rows: T[]): T[] {
  return scope.role === "admin" ? rows : rows.filter((r) => scope.matches(r));
}
