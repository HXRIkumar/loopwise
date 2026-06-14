import { describe, it, expect } from "vitest";
import { getDataScope, scopeFilter } from "./scope";
import type { Session } from "./auth";

const admin: Session = { userId: "a1", email: "admin@loop.test", name: "Admin", role: "ADMIN" };
const emp: Session = { userId: "e1", email: "emp@loop.test", name: "Emp", role: "EMPLOYEE" };

describe("getDataScope", () => {
  it("admin sees everything", () => {
    const s = getDataScope(admin);
    expect(s.isAdmin).toBe(true);
    expect(s.role).toBe("ADMIN");
    expect(s.matches({ ownerId: "anyone" })).toBe(true);
  });

  it("employee sees ONLY their own owned rows (predicate + where)", () => {
    const s = getDataScope(emp);
    expect(s.isAdmin).toBe(false);
    expect(s.role).toBe("EMPLOYEE");
    expect(s.userId).toBe("e1");
    expect(s.matches({ ownerId: "e1" })).toBe(true);
    expect(s.matches({ ownerId: "e2" })).toBe(false);
    expect(s.matches({ ownerId: null })).toBe(false);
    expect(s.where()).toEqual({ ownerId: "e1" });
  });

  it("no session sees nothing (safe default)", () => {
    const s = getDataScope(null);
    expect(s.isAdmin).toBe(false);
    expect(s.role).toBeNull();
    expect(s.matches({ ownerId: "x" })).toBe(false);
  });
});

describe("scopeFilter", () => {
  const rows = [{ ownerId: "e1" }, { ownerId: "e2" }, { ownerId: "e1" }, { ownerId: null }];

  it("admin keeps all rows", () => {
    expect(scopeFilter(getDataScope(admin), rows)).toHaveLength(4);
  });

  it("employee keeps only their own", () => {
    expect(scopeFilter(getDataScope(emp), rows)).toEqual([{ ownerId: "e1" }, { ownerId: "e1" }]);
  });

  it("no session keeps none", () => {
    expect(scopeFilter(getDataScope(null), rows)).toHaveLength(0);
  });
});
