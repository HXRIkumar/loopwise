/**
 * Auth core (Part B) — real email+password auth via a jose-signed JWT in an httpOnly cookie.
 * Runtime-agnostic (jose works in the Edge middleware AND Node routes); NO bcrypt/prisma here so the
 * middleware can import it. Password hashing (bcryptjs) lives in the login route + seed script (Node).
 * AUTH_SECRET (env, by name) signs/verifies the JWT — never printed.
 */
import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "loop_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 7; // 7 days (seconds)

export type Role = "ADMIN" | "EMPLOYEE";
export type Session = { userId: string; email: string; name: string; role: Role };

export function isRole(v: unknown): v is Role {
  return v === "ADMIN" || v === "EMPLOYEE";
}

function secretKey(): Uint8Array | null {
  const s = process.env.AUTH_SECRET;
  return s ? new TextEncoder().encode(s) : null;
}

/** Sign a session JWT. Throws if AUTH_SECRET is unset (login route maps that to a clear 500). */
export async function signSession(session: Session): Promise<string> {
  const key = secretKey();
  if (!key) throw new Error("AUTH_SECRET is not set");
  return new SignJWT({ email: session.email, name: session.name, role: session.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(session.userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE}s`)
    .sign(key);
}

/** Verify a session JWT → Session, or null (missing token/secret, expired, tampered). Never throws. */
export async function verifySession(token: string | undefined | null): Promise<Session | null> {
  const key = secretKey();
  if (!token || !key) return null;
  try {
    const { payload } = await jwtVerify(token, key);
    const { sub, email, name, role } = payload as Record<string, unknown>;
    if (typeof sub === "string" && typeof email === "string" && typeof name === "string" && isRole(role)) {
      return { userId: sub, email, name, role };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * PURE: is this path public (no auth required)? SAFETY-CRITICAL — `/api/*` is always public so the
 * channel service can POST delivery receipts to /api/receipts without a browser session (gating it
 * would break the idempotent fire→receipts loop). /login and /landing are public too.
 */
export function isPublicPath(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (p.startsWith("/api")) return true; // channel callbacks (/api/receipts) must stay UNAUTHENTICATED
  if (p === "/login" || p === "/landing") return true;
  if (p.startsWith("/login/") || p.startsWith("/landing/")) return true;
  return false;
}
