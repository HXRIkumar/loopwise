// Shared auth/session constants + PURE encode/decode for the role+branch session gate (Part 3).
// Kept runtime-agnostic (no next/headers) so the Edge middleware AND Node routes can import it.
// This is a SESSION/ROLE gate over one shared dataset — not real auth/multi-tenancy (documented).
import { isBranch, type BranchName } from "@/lib/branch";

export const SESSION_COOKIE = "loop_session";

export const ROLES = ["admin", "marketer"] as const;
export type Role = (typeof ROLES)[number];

/** A marketer is scoped to one branch; an admin sees everything (no branch). */
export type Session = { role: "admin" } | { role: "marketer"; branch: BranchName };

export function isRole(v: unknown): v is Role {
  return typeof v === "string" && (ROLES as readonly string[]).includes(v);
}

/** Serialize a session for the cookie value (compact JSON). */
export function encodeSession(s: Session): string {
  return JSON.stringify(s);
}

/** Parse a cookie value → Session, or null if missing/invalid (caller decides the default scope). */
export function decodeSession(raw: string | undefined | null): Session | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as { role?: unknown; branch?: unknown };
    if (o.role === "admin") return { role: "admin" };
    if (o.role === "marketer" && isBranch(o.branch)) return { role: "marketer", branch: o.branch };
    return null;
  } catch {
    return null; // legacy/garbage cookie → no valid session
  }
}
