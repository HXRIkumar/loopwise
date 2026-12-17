import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * The one KPI tile: small label (+ icon), a large tabular number, and an optional one-line hint.
 * Used by the dashboard, analytics and admin so every headline number reads the same way.
 */
export function Stat({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: LucideIcon;
  tone?: "default" | "primary" | "success" | "destructive";
  className?: string;
}) {
  return (
    <Card className={cn("flex flex-col justify-between gap-3 p-4 sm:p-5", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
        {Icon && <Icon aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground/70" />}
      </div>
      <div>
        <div
          className={cn(
            "break-words text-[22px] font-semibold leading-none tracking-[-0.02em] tabular-nums sm:text-[26px]",
            tone === "primary" && "text-primary",
            tone === "success" && "text-success",
            tone === "destructive" && "text-destructive"
          )}
        >
          {value}
        </div>
        {hint && <div className="mt-2 text-xs text-muted-foreground">{hint}</div>}
      </div>
    </Card>
  );
}
