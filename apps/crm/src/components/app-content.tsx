"use client";

import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

/**
 * Centers page content and caps width. Applies `h-full` ONLY on /loop, whose chat relies on a
 * definite full-viewport height chain (pinned input + internally-scrolling messages). Every other
 * page gets natural height so the scroll container shrink-wraps the content — fixes the /customers
 * "over-scroll into empty background" bug (h-full was forcing the wrapper to the viewport height,
 * leaving dead space below shorter/odd content).
 */
export function AppContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const fullHeight = pathname.startsWith("/loop");
  return <div className={cn("mx-auto w-full max-w-[1440px]", fullHeight && "h-full")}>{children}</div>;
}
