"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";

export type MemoryItem = {
  id: string;
  kind: string;
  content: string;
  source: string;
  scope: "me" | "team";
  createdAt: string;
  useCount: number;
};

const KIND_STYLE: Record<string, string> = {
  preference: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  fact: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  outcome: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
};

function ago(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : days < 30 ? `${days}d ago` : `${Math.floor(days / 30)}mo ago`;
}

/** What Loop remembers, where each note came from, and a way to make it forget. */
export function MemoryList({ memories, isAdmin }: { memories: MemoryItem[]; isAdmin: boolean }) {
  const router = useRouter();
  const [items, setItems] = useState(memories);
  const [error, setError] = useState<string | null>(null);

  async function forget(m: MemoryItem) {
    setError(null);
    setItems((xs) => xs.filter((x) => x.id !== m.id)); // optimistic
    const res = await fetch(`/api/memories/${m.id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      setItems((xs) => [...xs, m].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      setError("Couldn't forget that. Try again.");
      return;
    }
    router.refresh();
  }

  if (!items.length) {
    return (
      <p className="text-xs leading-relaxed text-muted-foreground">
        Nothing yet. Tell Loop a standing rule, like <span className="font-medium text-foreground">“remember: no discounts above 20%”</span>, and it will
        apply it to every future proposal. Approved campaigns are remembered automatically.
      </p>
    );
  }

  return (
    <>
      <ul className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
        {items.map((m) => {
          const canForget = m.scope === "me" || isAdmin;
          return (
            <li key={m.id} className="group relative text-xs leading-snug">
              <div className={canForget ? "pr-5" : undefined}>
                <span className={`mr-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide ${KIND_STYLE[m.kind] ?? ""}`}>
                  {m.kind}
                </span>
                <span className="text-foreground/90">{m.content}</span>
              </div>
              <div className="mt-0.5 text-[10px] text-muted-foreground">
                {m.source === "system" ? "recorded on approval" : "you asked Loop to remember"} · {ago(m.createdAt)}
                {m.useCount > 0 && ` · used ${m.useCount}×`}
                {m.scope === "team" && " · whole team"}
              </div>
              {canForget && (
                <button
                  type="button"
                  onClick={() => forget(m)}
                  aria-label={`Forget: ${m.content}`}
                  title="Forget this"
                  className="absolute right-0 top-0 rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p className="mt-2 text-[11px] text-destructive">{error}</p>}
    </>
  );
}
