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

  it("employee is not admin and carries their userId (Part C narrows to own data)", () => {
    const s = getDataScope(emp);
    expect(s.isAdmin).toBe(false);
    expect(s.role).toBe("EMPLOYEE");
    expect(s.userId).toBe("e1");
  });

  it("no session sees nothing (safe default)", () => {
    const s = getDataScope(null);
    expect(s.isAdmin).toBe(false);
    expect(s.role).toBeNull();
    expect(s.matches({ ownerId: "x" })).toBe(false);
  });
});

describe("scopeFilter", () => {
  it("admin keeps all owned rows", () => {
    const rows = [{ ownerId: "x" }, { ownerId: "y" }];
    expect(scopeFilter(getDataScope(admin), rows)).toHaveLength(2);
  });

  it("no session keeps none", () => {
    expect(scopeFilter(getDataScope(null), [{ ownerId: "x" }])).toHaveLength(0);
  });
});
