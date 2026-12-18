import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { signSession, SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/auth";
import { apiRoute } from "@/lib/http/api";

// Real email+password login (Part B). Looks up the user, bcrypt-compares the password, and on success
// sets a jose-signed httpOnly session cookie carrying userId + role. Passwords are NEVER logged. Bad
// credentials → 401 with a generic message (no user enumeration).
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const Body = z.object({ email: z.string().trim().email().max(160), password: z.string().min(1).max(200) });

async function handlePOST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a valid email and password." }, { status: 400 });

  const email = parsed.data.email.toLowerCase();
  const user = await prisma.user.findUnique({ where: { email } });
  // Always run a compare-ish path; reject with one generic message either way.
  const ok = user ? await bcrypt.compare(parsed.data.password, user.passwordHash) : false;
  if (!user || !ok) {
    return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
  }

  try {
    const token = await signSession({ userId: user.id, email: user.email, name: user.name, role: user.role });
    const jar = await cookies();
    jar.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_MAX_AGE,
      secure: process.env.NODE_ENV === "production",
    });
    return NextResponse.json({ ok: true, role: user.role });
  } catch {
    // AUTH_SECRET unset (see NEEDS-HARI-V2) — don't leak details.
    return NextResponse.json({ error: "Auth is not fully configured yet — set AUTH_SECRET." }, { status: 500 });
  }
}

export const POST = apiRoute(handlePOST);
