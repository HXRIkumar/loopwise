// Server-only helper to read the current session from the JWT cookie (Part B). Separate from
// lib/auth (which stays runtime-agnostic for the Edge middleware) because this uses next/headers.
import { cookies } from "next/headers";
import { SESSION_COOKIE, verifySession, type Session } from "@/lib/auth";

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  return verifySession(jar.get(SESSION_COOKIE)?.value);
}
