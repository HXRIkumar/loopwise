"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Users, Send, BarChart3, Sparkles, Image as ImageIcon, Menu, X, LogOut, Building2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { BuiltBy } from "@/components/built-by";
import { getDataScope } from "@/lib/scope";
import type { Session } from "@/lib/auth";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/customers", label: "Customers", icon: Users },
  { href: "/campaigns", label: "Campaigns", icon: Send },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/studio", label: "Studio", icon: ImageIcon },
  { href: "/loop", label: "Loop", icon: Sparkles },
];
// Admin gets the centralized cross-branch dashboard; marketers don't (it's the only cross-branch view).
const ADMIN_NAV = { href: "/admin", label: "Admin", icon: Building2 };
// Admins lead with the manager control center; the rest of the app follows.

/** Brand mark — renders /public/logo.png at a fixed HEIGHT (width auto → keeps aspect ratio, never
 *  stretched, vertically centered), falling back to a square ∞ mark if the file is missing. */
function LogoMark({ heightClass, markClass }: { heightClass: string; markClass?: string }) {
  const [ok, setOk] = useState(true);
  if (ok) {
    return (
      // Brand logo from /public; onError falls back to the ∞ text mark. next/image can't fall back on a missing file.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src="/logo.png"
        alt="Loopwise"
        onError={() => setOk(false)}
        className={cn(heightClass, "w-auto object-contain")}
      />
    );
  }
  return (
    <div
      className={cn(
        heightClass,
        "flex aspect-square items-center justify-center rounded-lg bg-primary text-primary-foreground"
      )}
    >
      <span className={cn("font-bold", markClass)}>∞</span>
    </div>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5 px-5 py-5">
      <LogoMark heightClass="h-9" markClass="text-lg" />
      <div className="leading-tight">
        <div className="text-sm font-semibold tracking-tight">Loopwise</div>
        <div className="text-[11px] text-muted-foreground">StyleArc co-pilot</div>
      </div>
    </div>
  );
}

function ScopeBadge({ session }: { session: Session | null }) {
  const scope = getDataScope(session);
  return (
    <div className="mx-3 mb-2 flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2">
      <div className={cn("rounded-md p-1.5", scope.isAdmin ? "bg-primary/10 text-primary" : "bg-muted text-foreground/70")}>
        {scope.isAdmin ? <Building2 className="h-3.5 w-3.5" /> : <Users className="h-3.5 w-3.5" />}
      </div>
      <div className="min-w-0 leading-tight">
        <div className="truncate text-xs font-medium">{session?.name ?? "Not signed in"}</div>
        <div className="truncate text-[11px] text-muted-foreground">
          {scope.isAdmin ? "Admin · all data" : "Employee · my data"}
        </div>
      </div>
    </div>
  );
}

function NavLinks({ isAdmin, onNavigate }: { isAdmin: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const items = isAdmin ? [ADMIN_NAV, ...NAV] : NAV;
  return (
    <nav className="flex-1 space-y-1 px-3">
      {items.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-primary/10 text-primary"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
            {label === "Loop" && (
              <span className="ml-auto rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                AI
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

async function signOut() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  window.location.href = "/login";
}

function Footer() {
  return (
    <div className="space-y-3 px-5 py-4 text-[11px] leading-relaxed text-muted-foreground">
      <div>
        <p className="font-medium text-foreground/70">Human-in-the-loop</p>
        <p>The agent proposes. You approve. Nothing fires unsupervised.</p>
      </div>
      <BuiltBy />
      <button
        type="button"
        onClick={signOut}
        className="inline-flex items-center gap-1.5 text-muted-foreground transition-colors hover:text-foreground"
      >
        <LogOut className="h-3.5 w-3.5" /> Sign out
      </button>
    </div>
  );
}

export function Sidebar({ session }: { session: Session | null }) {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const isAdmin = getDataScope(session).isAdmin;

  // Mobile drawer: lock body scroll, focus the close button, and close on Escape while open.
  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open]);

  return (
    <>
      {/* Desktop sidebar — md+ only. Sticky + h-screen so it stays pinned to the viewport while the
          page content scrolls the window (the shell uses natural window scroll, not an inner scroller). */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r bg-card/60 md:flex">
        <Brand />
        <ScopeBadge session={session} />
        <NavLinks isAdmin={isAdmin} />
        <Footer />
      </aside>

      {/* Mobile top bar with hamburger — below md only */}
      <header className="fixed inset-x-0 top-0 z-40 flex h-14 items-center gap-1 border-b bg-card/95 px-3 backdrop-blur md:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open navigation"
          className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <LogoMark heightClass="h-8" markClass="text-base" />
          <span className="text-sm font-semibold tracking-tight">Loopwise</span>
        </div>
      </header>

      {/* Mobile slide-in drawer — backdrop + panel; tapping a link or the backdrop closes it */}
      {open && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="absolute inset-0 bg-black/40"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="absolute inset-y-0 left-0 flex w-72 max-w-[80vw] flex-col border-r bg-card shadow-xl"
          >
            <div className="flex items-center justify-between pr-2">
              <Brand />
              <button
                ref={closeRef}
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close navigation"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <ScopeBadge session={session} />
            <NavLinks isAdmin={isAdmin} onNavigate={() => setOpen(false)} />
            <Footer />
          </aside>
        </div>
      )}
    </>
  );
}
