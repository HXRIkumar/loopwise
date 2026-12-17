import { describe, it, expect } from "vitest";
import { isPublicPath, isRole, signSession, verifySession, type Session } from "./auth";

describe("isPublicPath (safety-critical)", () => {
  it("keeps self-authenticating API routes reachable without a session", () => {
    expect(isPublicPath("/api/receipts")).toBe(true); // HMAC-signed by the channel service
    expect(isPublicPath("/api/stress")).toBe(true); // HMAC-signed
    expect(isPublicPath("/api/mcp")).toBe(true); // Bearer token
    expect(isPublicPath("/api/auth/login")).toBe(true);
    expect(isPublicPath("/api/auth/logout")).toBe(true);
  });

  it("requires a session for every other API route (fire, import, agent…)", () => {
    expect(isPublicPath("/api/campaigns/abc/fire")).toBe(false);
    expect(isPublicPath("/api/customers/import")).toBe(false);
    expect(isPublicPath("/api/agent")).toBe(false);
    expect(isPublicPath("/api")).toBe(false);
    // prefix tricks don't widen the allowlist
    expect(isPublicPath("/api/receiptsX")).toBe(false);
    expect(isPublicPath("/api/mcp-admin")).toBe(false);
    expect(isPublicPath("/api/authority")).toBe(false);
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
