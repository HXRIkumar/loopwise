/**
 * Org / Admin multi-branch rollup (Item 12) — PURE (no DB), unit-testable. StyleArc's dataset is one
 * real customer base; for the Admin view we partition it into named "branches" so a regional manager
 * can see per-branch performance. Branches are DERIVED deterministically from the customer id (a
 * stable hash → bucket) — it's an honest multi-branch *view* over the one dataset, not separate
 * tenants (documented in NEEDS-HARI-V2). Same id always lands in the same branch, so the view is
 * stable across reloads.
 */
// Branch set + derivation now live in the shared lib/branch (single source of truth); re-export so
// existing importers of this module keep working.
export { BRANCHES, branchOf, type BranchName } from "@/lib/branch";
import { BRANCHES, type BranchName } from "@/lib/branch";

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

// ── Per-EMPLOYEE rollup (Part C) — the admin-only, owner-based company view ─────────────────────────
export type EmployeeStat = {
  userId: string;
  name: string;
  email: string;
  customers: number;
  totalLtv: number;
  campaigns: number;
  atRisk: number; // high-churn customers
  attributedRevenue: number;
};

export type EmployeeRollup = {
  employees: EmployeeStat[]; // sorted: attributed revenue desc, then LTV
  totals: { employees: number; customers: number; totalLtv: number; campaigns: number; atRisk: number; attributedRevenue: number };
};

/** PURE: sort employees by performance + compute company totals. */
export function rollupEmployees(rows: EmployeeStat[]): EmployeeRollup {
  const employees = [...rows].sort(
    (a, b) => b.attributedRevenue - a.attributedRevenue || b.totalLtv - a.totalLtv
  );
  const totals = employees.reduce(
    (t, e) => ({
      employees: t.employees + 1,
      customers: t.customers + e.customers,
      totalLtv: t.totalLtv + e.totalLtv,
      campaigns: t.campaigns + e.campaigns,
      atRisk: t.atRisk + e.atRisk,
      attributedRevenue: t.attributedRevenue + e.attributedRevenue,
    }),
    { employees: 0, customers: 0, totalLtv: 0, campaigns: 0, atRisk: 0, attributedRevenue: 0 }
  );
  return { employees, totals };
}
