import { describe, it, expect } from "vitest";
import { branchOf, rollupBranches, rollupEmployees, BRANCHES, type BranchInput, type EmployeeStat } from "./rollup";

describe("rollupEmployees", () => {
  const stat = (over: Partial<EmployeeStat> & { userId: string; name: string }): EmployeeStat => ({
    email: over.userId + "@x", customers: 0, totalLtv: 0, campaigns: 0, atRisk: 0, attributedRevenue: 0, ...over,
  });

  it("sorts by attributed revenue (then LTV) and sums company totals", () => {
    const { employees, totals } = rollupEmployees([
      stat({ userId: "a", name: "A", customers: 50, totalLtv: 100, attributedRevenue: 10, campaigns: 2, atRisk: 3 }),
      stat({ userId: "b", name: "B", customers: 70, totalLtv: 300, attributedRevenue: 40, campaigns: 5, atRisk: 9 }),
      stat({ userId: "c", name: "C", customers: 80, totalLtv: 900, attributedRevenue: 40, campaigns: 1, atRisk: 1 }),
    ]);
    expect(employees.map((e) => e.userId)).toEqual(["c", "b", "a"]); // 40&40 → higher LTV (c) first
    expect(totals).toEqual({ employees: 3, customers: 200, totalLtv: 1300, campaigns: 8, atRisk: 13, attributedRevenue: 90 });
  });

  it("handles no employees", () => {
    expect(rollupEmployees([]).totals.employees).toBe(0);
  });
});

describe("branchOf", () => {
  it("is deterministic and always within the branch set", () => {
    for (const id of ["abc", "ckl9z", "cust_42", "x"]) {
      const b = branchOf(id);
      expect(BRANCHES).toContain(b);
      expect(branchOf(id)).toBe(b); // stable
    }
  });

  it("spreads a population across more than one branch", () => {
    const seen = new Set(Array.from({ length: 400 }, (_, i) => branchOf(`cust_${i}`)));
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("rollupBranches", () => {
  it("aggregates per branch and totals, sorted by LTV desc", () => {
    const rows: BranchInput[] = [
      { branch: "Mumbai", ltv: 100, atRisk: true, attributedRevenue: 40 },
      { branch: "Mumbai", ltv: 50, atRisk: false, attributedRevenue: 10 },
      { branch: "Delhi", ltv: 200, atRisk: true, attributedRevenue: 60 },
    ];
    const { branches, totals } = rollupBranches(rows);

    const mumbai = branches.find((b) => b.branch === "Mumbai")!;
    expect(mumbai).toMatchObject({ customers: 2, totalLtv: 150, atRisk: 1, attributedRevenue: 50 });
    const delhi = branches.find((b) => b.branch === "Delhi")!;
    expect(delhi).toMatchObject({ customers: 1, totalLtv: 200, atRisk: 1, attributedRevenue: 60 });

    expect(totals).toEqual({ customers: 3, totalLtv: 350, atRisk: 2, attributedRevenue: 110 });
    expect(branches[0].branch).toBe("Delhi"); // highest LTV first
  });

  it("includes every branch even with no customers", () => {
    const { branches } = rollupBranches([]);
    expect(branches).toHaveLength(BRANCHES.length);
    expect(branches.every((b) => b.customers === 0)).toBe(true);
  });
});
