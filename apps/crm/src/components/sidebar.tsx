"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Send,
  BarChart3,
  Sparkles,
  Image as ImageIcon,
  Menu,
  X,
  LogOut,
  Building2,
  Gauge,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BuiltBy } from "@/components/built-by";
import { getDataScope } from "@/lib/scope";
import type { Session } from "@/lib/auth";

type NavItem = { href: string; label: string; icon: LucideIcon; badge?: string };

const WORKSPACE: NavItem[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/customers", label: "Customers", icon: Users },
  { href: "/campaigns", label: "Campaigns", icon: Send },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/studio", label: "Studio", icon: ImageIcon },
];
const AGENT: NavItem[] = [
  { href: "/loop", label: "Loop", icon: Sparkles, badge: "AI" },
  { href: "/ai", label: "AI Ops", icon: Gauge },
];
// Admin gets the centralized cross-branch dashboard; marketers don't (it's the only cross-branch view).
const ADMIN_NAV: NavItem = { href: "/admin", label: "Admin", icon: Building2 };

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
    <Link href="/" className="flex items-center gap-2.5 rounded-lg px-2 py-1.5">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg border bg-card shadow-xs">
        <LogoMark heightClass="h-5" markClass="text-sm" />
      </span>
      <span className="leading-tight">
        <span className="block text-sm font-semibold tracking-[-0.01em]">Loopwise</span>
        <span className="block text-[11px] text-muted-foreground">StyleArc workspace</span>
      </span>
    </Link>
  );
}

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

function NavGroup({
  label,
  items,
  pathname,
  onNavigate,
}: {
  label?: string;
  items: NavItem[];
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <div className="space-y-0.5">
      {label && <div className="eyebrow px-2.5 pb-1.5 pt-1 text-[10px]">{label}</div>}
      {items.map(({ href, label: text, icon: Icon, badge }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition-colors",
              active
                ? "bg-card text-foreground shadow-xs ring-1 ring-border"
                : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground"
            )}
          >
            <Icon
              className={cn(
                "h-4 w-4 shrink-0 transition-colors",
                active ? "text-primary" : "text-muted-foreground/80 group-hover:text-foreground"
              )}
            />
            {text}
            {badge && (
              <span className="ml-auto rounded bg-primary/10 px-1.5 py-px font-mono text-[9.5px] font-semibold tracking-wider text-primary">
                {badge}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}

function NavLinks({ isAdmin, onNavigate }: { isAdmin: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
      {isAdmin && <NavGroup items={[ADMIN_NAV]} pathname={pathname} onNavigate={onNavigate} />}
      <NavGroup label="Workspace" items={WORKSPACE} pathname={pathname} onNavigate={onNavigate} />
      <NavGroup label="Agent" items={AGENT} pathname={pathname} onNavigate={onNavigate} />
    </nav>
  );
}

async function signOut() {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  window.location.href = "/login";
}

function initials(name: string | undefined) {
  if (!name) return "?";
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

function Footer({ session }: { session: Session | null }) {
  const scope = getDataScope(session);
  return (
    <div className="space-y-3 border-t px-3 pb-4 pt-3">
      <p className="px-2 text-[11px] leading-relaxed text-muted-foreground">
        <span className="font-medium text-foreground/80">Human-in-the-loop.</span> Loop proposes, you
        approve. Nothing sends unsupervised.
      </p>
      <BuiltBy className="px-2" />
      <div className="flex items-center gap-2.5 rounded-lg border bg-card p-2 shadow-xs">
        <span
          aria-hidden
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-xs font-semibold text-primary"
        >
          {initials(session?.name)}
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate text-[13px] font-medium">{session?.name ?? "Not signed in"}</div>
          <div className="truncate text-[11px] text-muted-foreground">
            {scope.isAdmin ? "Admin · all data" : "Employee · my data"}
          </div>
        </div>
        <button
          type="button"
          onClick={signOut}
          aria-label="Sign out"
          title="Sign out"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <LogOut className="h-3.5 w-3.5" />
        </button>
      </div>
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
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r bg-sidebar/70 backdrop-blur-sm md:flex">
        <div className="px-3 pb-2 pt-4">
          <Brand />
        </div>
        <NavLinks isAdmin={isAdmin} />
        <Footer session={session} />
      </aside>

      {/* Mobile top bar with hamburger — below md only */}
      <header className="fixed inset-x-0 top-0 z-40 flex h-14 items-center gap-1 border-b bg-card/85 px-3 backdrop-blur-md md:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open navigation"
          className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Menu className="h-5 w-5" />
        </button>
        <Brand />
      </header>

      {/* Mobile slide-in drawer — backdrop + panel; tapping a link or the backdrop closes it */}
      {open && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="absolute inset-0 bg-foreground/30 backdrop-blur-[2px] animate-in fade-in-0 duration-200"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="absolute inset-y-0 left-0 flex w-72 max-w-[82vw] flex-col border-r bg-sidebar shadow-pop animate-in slide-in-from-left duration-200"
          >
            <div className="flex items-center justify-between px-3 pb-2 pt-4">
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
            <NavLinks isAdmin={isAdmin} onNavigate={() => setOpen(false)} />
            <Footer session={session} />
          </aside>
        </div>
      )}
    </>
  );
}
