import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Section header (Item 11) — the one consistent "small violet icon + title (+ optional hint / right
 * action)" used across pages, so section intros read the same everywhere. Presentational only.
 */
export function SectionHeader({
  icon: Icon,
  title,
  hint,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  hint?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-2", className)}>
      <div className="flex items-center gap-2 text-sm font-semibold">
        {Icon && <Icon className="h-4 w-4 text-primary" />}
        {title}
        {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
      </div>
      {action}
    </div>
  );
}
