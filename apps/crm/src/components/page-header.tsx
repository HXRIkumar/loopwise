import { cn } from "@/lib/utils";

/**
 * The one page header: optional mono eyebrow (section / breadcrumb), title, one-line description,
 * and right-aligned actions. Sits on the canvas (no band) with a hairline below, so every page opens
 * the same way.
 */
export function PageHeader({
  title,
  description,
  eyebrow,
  children,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  eyebrow?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex flex-col gap-4 border-b px-4 pb-5 pt-6 sm:flex-row sm:items-end sm:justify-between sm:px-8 sm:pt-8",
        className
      )}
    >
      <div className="min-w-0 space-y-1.5">
        {eyebrow && <div className="eyebrow flex items-center gap-1.5">{eyebrow}</div>}
        <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] sm:text-2xl">{title}</h1>
        {description && <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex shrink-0 flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}
