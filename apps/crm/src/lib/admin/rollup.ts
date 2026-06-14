/**
 * Org / Admin multi-branch rollup (Item 12) — PURE (no DB), unit-testable. StyleArc's dataset is one
 * real customer base; for the Admin view we partition it into named "branches" so a regional manager
 * can see per-branch performance. Branches are DERIVED deterministically from the customer id (a
 * stable hash → bucket) — it's an honest multi-branch *view* over the one dataset, not separate
 * tenants (documented in NEEDS-HARI-V2). Same id always lands in the same branch, so the view is
 * stable across reloads.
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

export type BranchInput = {
  branch: BranchName;
  ltv: number;
  atRisk: boolean; // high churn band (from the predictive score)
  attributedRevenue: number; // campaign-attributed revenue for this customer's orders
};

export type BranchRollup = {
  branch: BranchName;
  customers: number;
  totalLtv: number;
  atRisk: number;
  attributedRevenue: number;
};

export type AdminRollup = {
  branches: BranchRollup[]; // sorted by total LTV desc
  totals: { customers: number; totalLtv: number; atRisk: number; attributedRevenue: number };
};

/** Aggregate per-branch rollups + centralized totals from already-assigned customer rows. */
export function rollupBranches(rows: BranchInput[]): AdminRollup {
  const map = new Map<BranchName, BranchRollup>(
    BRANCHES.map((b) => [b, { branch: b, customers: 0, totalLtv: 0, atRisk: 0, attributedRevenue: 0 }])
  );
  for (const r of rows) {
    const x = map.get(r.branch);
    if (!x) continue;
    x.customers += 1;
    x.totalLtv += r.ltv;
    if (r.atRisk) x.atRisk += 1;
    x.attributedRevenue += r.attributedRevenue;
  }
  const branches = [...map.values()].sort((a, b) => b.totalLtv - a.totalLtv);
  const totals = branches.reduce(
    (t, b) => ({
      customers: t.customers + b.customers,
      totalLtv: t.totalLtv + b.totalLtv,
      atRisk: t.atRisk + b.atRisk,
      attributedRevenue: t.attributedRevenue + b.attributedRevenue,
    }),
    { customers: 0, totalLtv: 0, atRisk: 0, attributedRevenue: 0 }
  );
  return { branches, totals };
}
