import { describe, it, expect } from "vitest";
import { isPublicPath, isRole, signSession, verifySession, type Session } from "./auth";

describe("isPublicPath (safety-critical)", () => {
  it("keeps /api/* public — channel receipts must stay UNAUTHENTICATED", () => {
    expect(isPublicPath("/api/receipts")).toBe(true);
    expect(isPublicPath("/api/campaigns/abc/fire")).toBe(true);
    expect(isPublicPath("/api")).toBe(true);
  });

  it("login + landing are public", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/login/")).toBe(true);
    expect(isPublicPath("/landing")).toBe(true);
  });

  it("app pages require auth", () => {
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/customers")).toBe(false);
    expect(isPublicPath("/admin")).toBe(false);
    expect(isPublicPath("/campaigns/new")).toBe(false);
  });
});

describe("isRole", () => {
  it("accepts only ADMIN / EMPLOYEE", () => {
    expect(isRole("ADMIN")).toBe(true);
    expect(isRole("EMPLOYEE")).toBe(true);
    expect(isRole("marketer")).toBe(false);
    expect(isRole(null)).toBe(false);
    expect(isRole(undefined)).toBe(false);
  });
});

describe("session JWT round-trip", () => {
  const SECRET = "test-only-secret-min-32-bytes-loooooong";
  const session: Session = { userId: "u1", email: "admin@loop.test", name: "Avni", role: "ADMIN" };

  it("signs a session and verifies it back", async () => {
    process.env.AUTH_SECRET = SECRET;
    const token = await signSession(session);
    expect(typeof token).toBe("string");
    expect(await verifySession(token)).toEqual(session);
  });

  it("returns null for a tampered/garbage token", async () => {
    process.env.AUTH_SECRET = SECRET;
    expect(await verifySession("not.a.jwt")).toBeNull();
    const token = await signSession(session);
    expect(await verifySession(token + "x")).toBeNull();
  });

  it("returns null when AUTH_SECRET is missing (never throws)", async () => {
    const prev = process.env.AUTH_SECRET;
    delete process.env.AUTH_SECRET;
    expect(await verifySession("anything")).toBeNull();
    process.env.AUTH_SECRET = prev;
  });
});
