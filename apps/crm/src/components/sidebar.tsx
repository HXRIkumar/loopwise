"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Users, Send, BarChart3, Sparkles, Image as ImageIcon, Menu, X } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/customers", label: "Customers", icon: Users },
  { href: "/campaigns", label: "Campaigns", icon: Send },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/studio", label: "Studio", icon: ImageIcon },
  { href: "/loop", label: "Loop", icon: Sparkles },
];

/** Brand mark — renders /public/loop-logo.svg when present, falling back to the ∞ text mark until
 *  the owner drops the logo file in (see BUILD-LOG.md). */
function LogoMark({ className, markClass }: { className?: string; markClass?: string }) {
  const [ok, setOk] = useState(true);
  if (ok) {
    return (
      // Brand logo from /public; onError falls back to the ∞ text mark (file dropped in later) — next/image can't fall back on a missing file.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src="/loop-logo.svg"
        alt="Loop"
        onError={() => setOk(false)}
        className={cn("object-contain", className)}
      />
    );
  }
  return (
    <div className={cn("flex items-center justify-center rounded-lg bg-primary text-primary-foreground", className)}>
      <span className={cn("font-bold", markClass)}>∞</span>
    </div>
  );
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5 px-5 py-5">
      <LogoMark className="h-8 w-8 rounded-lg" markClass="text-base" />
      <div className="leading-tight">
        <div className="text-sm font-semibold tracking-tight">Loop</div>
        <div className="text-[11px] text-muted-foreground">StyleArc co-pilot</div>
      </div>
    </div>
  );
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex-1 space-y-1 px-3">
      {NAV.map(({ href, label, icon: Icon }) => {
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

function Footer() {
  return (
    <div className="px-5 py-4 text-[11px] leading-relaxed text-muted-foreground">
      <p className="font-medium text-foreground/70">Human-in-the-loop</p>
      <p>The agent proposes. You approve. Nothing fires unsupervised.</p>
    </div>
  );
}

export function Sidebar() {
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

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
      {/* Desktop sidebar — md+ only, unchanged from before */}
      <aside className="hidden h-full w-60 shrink-0 flex-col border-r bg-card/60 md:flex">
        <Brand />
        <NavLinks />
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
          <LogoMark className="h-7 w-7 rounded-lg" markClass="text-sm" />
          <span className="text-sm font-semibold tracking-tight">Loop</span>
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
            <NavLinks onNavigate={() => setOpen(false)} />
            <Footer />
          </aside>
        </div>
      )}
    </>
  );
}
