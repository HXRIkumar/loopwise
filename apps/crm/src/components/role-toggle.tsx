"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, User } from "lucide-react";
import { cn } from "@/lib/utils";

/** Marketer / Admin view toggle (Item 12). Reflects the current view by route and switches between
 *  the marketer app (/) and the centralized Admin rollup (/admin). A presentational view switch over
 *  the one real dataset (not separate tenants) — see NEEDS-HARI-V2. */
export function RoleToggle({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const isAdmin = pathname.startsWith("/admin");
  const tab = "flex items-center justify-center gap-1.5 rounded-md py-1.5 transition-colors";
  const on = "bg-card text-primary shadow-sm";
  const off = "text-muted-foreground hover:text-foreground";
  return (
    <div className="mx-3 mb-2 grid grid-cols-2 gap-1 rounded-lg border bg-muted/40 p-1 text-xs font-medium">
      <Link href="/" onClick={onNavigate} className={cn(tab, !isAdmin ? on : off)}>
        <User className="h-3.5 w-3.5" /> Marketer
      </Link>
      <Link href="/admin" onClick={onNavigate} className={cn(tab, isAdmin ? on : off)}>
        <Building2 className="h-3.5 w-3.5" /> Admin
      </Link>
    </div>
  );
}
