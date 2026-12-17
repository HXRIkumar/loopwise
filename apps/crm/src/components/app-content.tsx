"use client";

import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * Centers page content and caps width.
 *
 * The (app) shell uses natural WINDOW scroll, so by default the body sizes to its content and a page
 * can never over-scroll into empty background (fixes the /customers bug at its root).
 *
 * /loop is the exception: its chat needs a definite full-viewport height chain (pinned composer +
 * internally-scrolling messages), so here we LOCK the wrapper to the viewport — `100dvh` minus the
 * fixed mobile top bar (3.5rem, cleared by the layout's pt-14), and the full viewport on desktop
 * (md:pt-0). That keeps /loop exactly one screen tall (no window scroll) while every other page flows.
 */
export function AppContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isLoop = pathname.startsWith("/loop");
  return (
    <div
      // keyed by route so each page gets the same short entrance (skipped on /loop and under reduced motion)
      key={isLoop ? "loop" : pathname}
      className={cn(
        "mx-auto w-full max-w-[1440px]",
        isLoop
          ? "h-[calc(100dvh-3.5rem)] md:h-screen" // viewport-locked: internal chat scroll, no window scroll
          : "animate-enter pb-24 md:pb-12" // natural height; bottom clearance so the floating Loop button never overlaps content
      )}
    >
      {children}
    </div>
  );
}
