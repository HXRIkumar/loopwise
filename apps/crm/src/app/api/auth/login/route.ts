import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { SESSION_COOKIE, encodeSession, type Session } from "@/lib/auth";
import { BRANCHES } from "@/lib/branch";

// Role + branch session gate (Part 3): the user picks Admin (sees all) or Marketer + a branch (scoped
// to that branch). "Continue with Google" is a styled session entry — still picks role/branch; no real
// OAuth, no password store. Documented as role/session scoping over one dataset, not authentication.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const Body = z.object({
  role: z.enum(["admin", "marketer"]),
  branch: z.enum(BRANCHES).optional(),
  method: z.enum(["email", "google"]).optional(),
  email: z.string().email().optional(),
});
const WEEK = 60 * 60 * 24 * 7;

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "invalid login" }, { status: 400 });

  const { role, branch } = parsed.data;
  if (role === "marketer" && !branch) {
    return NextResponse.json({ error: "pick a branch to continue as a marketer" }, { status: 400 });
  }
  const session: Session = role === "marketer" ? { role, branch: branch! } : { role: "admin" };

  const jar = await cookies();
  jar.set(SESSION_COOKIE, encodeSession(session), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: WEEK,
    secure: process.env.NODE_ENV === "production",
  });
  return NextResponse.json({ ok: true, session });
}
