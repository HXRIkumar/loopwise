import { cn } from "@/lib/utils";

/** Violet tag chips. `max` truncates with a "+N" overflow chip (for compact table rows). */
export function TagChips({ tags, max, className }: { tags: string[]; max?: number; className?: string }) {
  if (tags.length === 0) return null;
  const shown = max ? tags.slice(0, max) : tags;
  const extra = tags.length - shown.length;
  return (
    <div className={cn("flex flex-wrap gap-1", className)}>
      {shown.map((t) => (
        <span
          key={t}
          className="rounded-full border border-primary/20 bg-primary/[0.06] px-2 py-0.5 text-[10px] font-medium text-primary"
        >
          {t}
        </span>
      ))}
      {extra > 0 && (
        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">+{extra}</span>
      )}
    </div>
  );
}
