import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Section header — the one consistent "icon + title (+ optional hint / right action)" used to open a
 * section inside a page, so section intros read the same everywhere. Presentational only.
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
    <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-1", className)}>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h2 className="flex items-center gap-2 text-sm font-semibold tracking-[-0.01em]">
          {Icon && <Icon className="h-4 w-4 self-center text-primary" />}
          {title}
        </h2>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      {action}
    </div>
  );
}
