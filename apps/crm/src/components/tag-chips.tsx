import { cn } from "@/lib/utils";

/** Quiet tag chips. `max` truncates with a "+N" overflow chip (for compact table rows). */
export function TagChips({ tags, max, className }: { tags: string[]; max?: number; className?: string }) {
  if (tags.length === 0) return null;
  const shown = max ? tags.slice(0, max) : tags;
  const extra = tags.length - shown.length;
  return (
    <div className={cn("flex flex-wrap gap-1", className)}>
      {shown.map((t) => (
        <span
          key={t}
          className="rounded-md border bg-muted/60 px-1.5 py-px text-[10.5px] font-medium text-foreground/70"
        >
          {t}
        </span>
      ))}
      {extra > 0 && (
        <span className="rounded-md px-1 py-px text-[10.5px] text-muted-foreground">+{extra}</span>
      )}
    </div>
  );
}
