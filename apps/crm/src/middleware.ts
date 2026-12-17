import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession, isPublicPath } from "@/lib/auth";

/**
 * Auth gate for pages AND API routes. Unauthenticated page requests are redirected to /login;
 * unauthenticated API requests get a 401 JSON error. A valid jose-signed JWT cookie (set by
 * POST /api/auth/login) lets both through. Runs in the Edge runtime (jose works there).
 *
 * The few API routes that authenticate another way are allowlisted in lib/auth.ts
 * (PUBLIC_API_PREFIXES): channel-service callbacks are HMAC-signed, MCP uses a bearer token.
 */
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();

  const session = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (session) return NextResponse.next();

  if (pathname === "/api" || pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: { code: "unauthenticated", message: "sign in required" } },
      { status: 401 }
    );
  }

  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.searchParams.set("next", pathname); // sanitized on the login side
  return NextResponse.redirect(url);
}

export const config = {
  // Run on everything (API routes included) EXCEPT Next internals, OG image routes and static images.
  matcher: [
    "/((?!_next/static|_next/image|opengraph-image|twitter-image|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp)).*)",
  ],
};
