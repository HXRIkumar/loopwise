/**
 * Branches — the shared, single source of truth for StyleArc's branch/region set + the deterministic
 * derivation (used by Part 2 add-customer, Part 3 role/branch scoping, and the admin rollup).
 *
 * StyleArc is one real dataset; "branches" partition it so a regional marketer sees only their slice
 * and an admin sees everything. A customer's branch is the persisted `Customer.branch` column when set
 * (new customers choose it; a backfill can set existing rows), else a STABLE hash of the id — so the
 * view never flips between reloads and scoping works even before the column is backfilled.
 */
export const BRANCHES = ["Mumbai", "Delhi", "Bengaluru", "Kolkata"] as const;
export type BranchName = (typeof BRANCHES)[number];

/** Stable string hash (djb-ish) → branch. Deterministic: same id → same branch every time. */
function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

export function branchOf(customerId: string): BranchName {
  return BRANCHES[hash(customerId) % BRANCHES.length];
}

export function isBranch(v: unknown): v is BranchName {
  return typeof v === "string" && (BRANCHES as readonly string[]).includes(v);
}

/** A customer's effective branch: the persisted column when valid, else the stable derived one. */
export function effectiveBranch(c: { id: string; branch?: string | null }): BranchName {
  return isBranch(c.branch) ? c.branch : branchOf(c.id);
}
