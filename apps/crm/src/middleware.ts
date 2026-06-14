import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession, isPublicPath } from "@/lib/auth";

/**
 * Real auth gate (Part B). Unauthenticated PAGE requests are redirected to /login; a valid jose-signed
 * JWT cookie (set by POST /api/auth/login) lets them through. Runs in the Edge runtime — jose verifies
 * there (no bcrypt/prisma in this path).
 *
 * SAFETY-CRITICAL: this gates PAGES only. The matcher excludes /api/* (and isPublicPath double-guards
 * it) so the channel service can POST delivery receipts to /api/receipts WITHOUT a browser session —
 * gating it would break the idempotent fire→receipts loop. OG images + static assets are excluded too.
 */
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();

  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (session) return NextResponse.next();

  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.searchParams.set("next", pathname); // sanitized on the login side
  return NextResponse.redirect(url);
}

export const config = {
  // Run on everything EXCEPT api routes, Next internals, OG image routes, and static image files.
  matcher: [
    "/((?!api|_next/static|_next/image|opengraph-image|twitter-image|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp)).*)",
  ],
};
