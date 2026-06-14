// Server-only helper to read the current session from the cookie (Part 3). Separate from lib/auth
// (which stays runtime-agnostic for the Edge middleware) because this uses next/headers.
import { cookies } from "next/headers";
import { SESSION_COOKIE, decodeSession, type Session } from "@/lib/auth";

export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  return decodeSession(jar.get(SESSION_COOKIE)?.value);
}
