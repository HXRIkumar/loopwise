// Compact time formatting shared by server and client components (no "use client" on purpose).

/** "12s ago" / "4m ago" / "3h ago" / "5d ago" / "6mo ago" / "1y ago" — for dense lists. */
export function timeAgo(date: Date, now: number): string {
  const s = Math.max(0, Math.round((now - date.getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  const mo = Math.round(d / 30);
  if (mo < 12) return `${mo}mo ago`;
  return `${Math.round(d / 365)}y ago`;
}

/** "+0.4s" / "+12s" / "+3m" / "+2h" / "+1d" — elapsed since a reference event. */
export function formatElapsed(ms: number): string {
  if (ms < 10_000) return `+${(ms / 1000).toFixed(1)}s`;
  if (ms < 60_000) return `+${Math.round(ms / 1000)}s`;
  if (ms < 3_600_000) return `+${Math.round(ms / 60_000)}m`;
  if (ms < 86_400_000) return `+${Math.round(ms / 3_600_000)}h`;
  return `+${Math.round(ms / 86_400_000)}d`;
}
