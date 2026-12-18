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
/**
 * API routes that do NOT use the browser session because they authenticate another way:
 *   /api/auth/*          — logging in / out
 *   /api/receipts, /api/stress — channel-service callbacks, HMAC-signed (lib/http/signing.ts)
 *   /api/mcp             — MCP clients, Bearer MCP_API_TOKEN
 * Every other /api route requires a valid session (401 otherwise).
 */
export const PUBLIC_API_PREFIXES = ["/api/auth/", "/api/receipts", "/api/stress", "/api/mcp"] as const;

export function isPublicApiPath(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, "");
  return PUBLIC_API_PREFIXES.some((prefix) => p === prefix.replace(/\/$/, "") || p.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`));
}

export function isPublicPath(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (p === "/api" || p.startsWith("/api/")) return isPublicApiPath(p);
  if (p === "/login" || p === "/landing") return true;
  if (p.startsWith("/login/") || p.startsWith("/landing/")) return true;
  return false;
}
