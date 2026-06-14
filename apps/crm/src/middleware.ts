import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";

/**
 * Login gate (Item 10) — a SESSION/PRESENTATION gate, not a credential store. Unauthenticated page
 * requests are redirected to /login; once a session cookie is set (POST /api/auth/login), pages work
 * unchanged.
 *
 * IMPORTANT: this gates PAGES only. The matcher excludes /api/* on purpose — the channel service
 * posts delivery receipts to /api/receipts WITHOUT a browser session, and gating that would break the
 * idempotent receipt loop (the centerpiece). OG images and static assets are excluded too.
 */
const PUBLIC_PAGES = ["/login", "/landing"];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Public pages render without a session (the matcher already excludes /api, _next, OG, and assets).
  if (PUBLIC_PAGES.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    return NextResponse.next();
  }

  if (req.cookies.get(SESSION_COOKIE)?.value) return NextResponse.next();

  const url = req.nextUrl.clone();
  url.pathname = "/login";
  // remember where they were headed (sanitized on the login side) so we can return them there
  url.searchParams.set("next", pathname);
  return NextResponse.redirect(url);
}

export const config = {
  // Run on everything EXCEPT api routes, Next internals, OG image routes, and static image files.
  matcher: [
    "/((?!api|_next/static|_next/image|opengraph-image|twitter-image|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp)).*)",
  ],
};
