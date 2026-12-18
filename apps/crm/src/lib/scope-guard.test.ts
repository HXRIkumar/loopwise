import { describe, it, expect, vi, beforeEach } from "vitest";

const session = vi.hoisted(() => ({ current: null as null | { userId: string; role: "ADMIN" | "EMPLOYEE"; email: string; name: string } }));
const rows = vi.hoisted(() => new Map<string, { ownerId: string | null }>());

vi.mock("@/lib/session", () => ({ getSession: async () => session.current }));
vi.mock("@/lib/prisma", () => {
  const findUnique = async ({ where }: { where: { id: string } }) => rows.get(where.id) ?? null;
  return { prisma: { campaign: { findUnique }, customer: { findUnique } } };
});

import { canAccess, requireAccess } from "./scope-guard";

const as = (role: "ADMIN" | "EMPLOYEE", userId: string) => (session.current = { userId, role, email: `${userId}@x`, name: userId });

describe("per-record access", () => {
  beforeEach(() => {
    rows.clear();
    rows.set("c-mine", { ownerId: "emp-1" });
    rows.set("c-theirs", { ownerId: "emp-2" });
  });

  it("lets an employee open only what they own", async () => {
    as("EMPLOYEE", "emp-1");
    expect(await canAccess("campaign", "c-mine")).toBe(true);
    expect(await canAccess("campaign", "c-theirs")).toBe(false);
    expect(await canAccess("customer", "missing")).toBe(false);
  });

  it("lets an admin open anything, and nobody without a session", async () => {
    as("ADMIN", "admin-1");
    expect(await canAccess("campaign", "c-theirs")).toBe(true);
    session.current = null;
    expect(await canAccess("campaign", "c-mine")).toBe(false);
  });

  it("answers an out-of-scope id with 404, so ids reveal nothing", async () => {
    as("EMPLOYEE", "emp-1");
    await expect(requireAccess("campaign", "c-theirs")).rejects.toMatchObject({ status: 404, code: "not_found" });
  });
});
