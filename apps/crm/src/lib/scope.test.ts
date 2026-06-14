import { describe, it, expect } from "vitest";
import { getScope, scopeFilter } from "./scope";
import { branchOf } from "./branch";

describe("getScope", () => {
  it("admin sees everything", () => {
    const s = getScope({ role: "admin" });
    expect(s.role).toBe("admin");
    expect(s.branch).toBeNull();
    expect(s.matches({ id: "x", branch: "Kolkata" })).toBe(true);
    expect(s.matches({ id: "y", branch: null })).toBe(true);
    expect(s.label).toMatch(/all/i);
  });

  it("a marketer matches only their branch (persisted column)", () => {
    const s = getScope({ role: "marketer", branch: "Kolkata" });
    expect(s.matches({ id: "a", branch: "Kolkata" })).toBe(true);
    expect(s.matches({ id: "b", branch: "Mumbai" })).toBe(false);
    expect(s.label).toBe("Kolkata branch");
  });

  it("a marketer matches by DERIVED branch when the column is null (pre-backfill)", () => {
    // pick an id and target its derived branch so the assertion is deterministic
    const id = "cust_derived_42";
    const derived = branchOf(id);
    expect(getScope({ role: "marketer", branch: derived }).matches({ id, branch: null })).toBe(true);
    const other = derived === "Mumbai" ? "Delhi" : "Mumbai";
    expect(getScope({ role: "marketer", branch: other }).matches({ id, branch: null })).toBe(false);
  });

  it("a null/invalid session defaults to admin (see-all) — non-breaking", () => {
    expect(getScope(null).role).toBe("admin");
    expect(getScope(null).matches({ id: "z" })).toBe(true);
  });
});

describe("scopeFilter", () => {
  const rows = [
    { id: "1", branch: "Kolkata" },
    { id: "2", branch: "Mumbai" },
    { id: "3", branch: "Kolkata" },
  ];
  it("returns all rows for admin, only the branch's rows for a marketer", () => {
    expect(scopeFilter(getScope({ role: "admin" }), rows)).toHaveLength(3);
    const kol = scopeFilter(getScope({ role: "marketer", branch: "Kolkata" }), rows);
    expect(kol.map((r) => r.id)).toEqual(["1", "3"]);
  });
});
