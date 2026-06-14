import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { SESSION_COOKIE } from "@/lib/auth";

// Session/presentation gate (Item 10): "Continue" / "Continue with Google" set a session cookie and
// proceed into the app. NOT a credential store — there's no password check; it's a take-home gate so
// the app isn't wide open (documented in NEEDS-HARI-V2). The cookie is httpOnly so the middleware
// (server-side) reads it; the value is just a session marker, never a secret.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const Body = z.object({
  email: z.string().email().optional(),
  method: z.enum(["email", "google"]).optional(),
});
const WEEK = 60 * 60 * 24 * 7;

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  const email = parsed.success ? parsed.data.email : undefined;
  const jar = await cookies();
  jar.set(SESSION_COOKIE, email || "guest", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: WEEK,
    secure: process.env.NODE_ENV === "production",
  });
  return NextResponse.json({ ok: true });
}
