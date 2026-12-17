import Link from "next/link";
import type { Channel, CommStatus } from "@prisma/client";
import { CHANNEL_DOT } from "@/components/badges";
import { CHANNEL_LABEL } from "@/lib/display";
import { cn } from "@/lib/utils";

/**
 * Real delivery activity, rendered from Communication + CommunicationEvent rows (no fabricated data):
 *   EventFeed     — the latest lifecycle events the channel service reported, newest first
 *   SendsTable    — the most recently fired campaigns with their real per-stage funnel
 * Server components: relative times are computed at request time (pages are force-dynamic).
 */

export type FeedEvent = {
  id: string;
  type: CommStatus;
  occurredAt: Date;
  customerName: string;
  customerId: string;
  campaignName: string;
  campaignId: string;
  channel: Channel;
};

export type SendRow = {
  id: string;
  name: string;
  channel: Channel;
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  converted: number;
  failed: number;
  lastAt: Date | null;
};

/** "12s" / "4m" / "3h" / "5d" / "6mo" / "1y" — compact, for timestamps in dense lists. */
export function timeAgo(date: Date, now = Date.now()): string {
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

export const EVENT_VERB: Record<CommStatus, string> = {
  QUEUED: "was queued for",
  SENT: "was sent",
  DELIVERED: "received",
  OPENED: "opened",
  READ: "read",
  CLICKED: "clicked",
  CONVERTED: "bought from",
  FAILED: "couldn't be reached by",
};

export const EVENT_DOT: Record<CommStatus, string> = {
  QUEUED: "bg-foreground/20",
  SENT: "bg-foreground/30",
  DELIVERED: "bg-[var(--funnel-4)]",
  OPENED: "bg-[var(--funnel-3)]",
  READ: "bg-[var(--funnel-2)]",
  CLICKED: "bg-warning",
  CONVERTED: "bg-success",
  FAILED: "bg-destructive",
};

export function EventFeed({ events, now }: { events: FeedEvent[]; now: number }) {
  return (
    <ol className="relative space-y-0.5">
      <span aria-hidden className="absolute bottom-3 left-[5px] top-3 w-px bg-border" />
      {events.map((e) => (
        <li key={e.id} className="relative flex items-start gap-3 rounded-md py-1.5 pr-1">
          <span
            aria-hidden
            className={cn("relative mt-[7px] h-[11px] w-[11px] shrink-0 rounded-full border-2 border-card", EVENT_DOT[e.type])}
          />
          <div className="min-w-0 flex-1 text-[13px] leading-snug">
            <Link href={`/customers/${e.customerId}`} className="font-medium hover:text-primary">
              {e.customerName}
            </Link>{" "}
            <span className="text-muted-foreground">{EVENT_VERB[e.type]}</span>{" "}
            <Link href={`/campaigns/${e.campaignId}`} className="text-foreground/90 hover:text-primary">
              {e.campaignName}
            </Link>
            <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10.5px] text-muted-foreground">
              <span className={cn("h-1.5 w-1.5 rounded-full", CHANNEL_DOT[e.channel])} />
              {CHANNEL_LABEL[e.channel]}
              <span aria-hidden>·</span>
              <time dateTime={e.occurredAt.toISOString()} title={e.occurredAt.toLocaleString("en-IN")}>
                {timeAgo(e.occurredAt, now)}
              </time>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

/** One horizontal bar per campaign: nested stage widths (sent → delivered → opened → clicked → converted). */
export function FunnelBar({ row, className }: { row: Pick<SendRow, "sent" | "delivered" | "opened" | "clicked" | "converted">; className?: string }) {
  const w = (n: number) => (row.sent ? `${Math.max(n > 0 ? 1.5 : 0, (n / row.sent) * 100)}%` : "0%");
  return (
    <div className={cn("relative h-2 overflow-hidden rounded-full bg-foreground/[0.06]", className)}>
      <span className="absolute inset-y-0 left-0 rounded-full bg-[var(--funnel-5)]" style={{ width: w(row.delivered) }} />
      <span className="absolute inset-y-0 left-0 rounded-full bg-[var(--funnel-3)]" style={{ width: w(row.opened) }} />
      <span className="absolute inset-y-0 left-0 rounded-full bg-[var(--funnel-1)]" style={{ width: w(row.clicked) }} />
      <span className="absolute inset-y-0 left-0 rounded-full bg-[var(--funnel-convert)]" style={{ width: w(row.converted) }} />
    </div>
  );
}

export function FunnelLegend({ className }: { className?: string }) {
  const items = [
    ["Delivered", "bg-[var(--funnel-5)]"],
    ["Opened", "bg-[var(--funnel-3)]"],
    ["Clicked", "bg-[var(--funnel-1)]"],
    ["Converted", "bg-[var(--funnel-convert)]"],
  ] as const;
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground", className)}>
      {items.map(([label, cls]) => (
        <span key={label} className="inline-flex items-center gap-1.5">
          <span className={cn("h-2 w-2 rounded-full", cls)} />
          {label}
        </span>
      ))}
    </div>
  );
}

export function SendsTable({ rows, now }: { rows: SendRow[]; now: number }) {
  return (
    <ul className="divide-y">
      {rows.map((r) => {
        const cvr = r.sent ? Math.round((r.converted / r.sent) * 1000) / 10 : 0;
        return (
          <li key={r.id}>
            <Link
              href={`/campaigns/${r.id}`}
              className="group grid grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,14rem)_4.5rem]"
            >
              <div className="min-w-0">
                <div className="truncate text-[13px] font-medium group-hover:text-primary">{r.name}</div>
                <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10.5px] text-muted-foreground">
                  <span className={cn("h-1.5 w-1.5 rounded-full", CHANNEL_DOT[r.channel])} />
                  {CHANNEL_LABEL[r.channel]}
                  <span aria-hidden>·</span>
                  {r.sent} sent
                  {r.lastAt && (
                    <>
                      <span aria-hidden>·</span>
                      {timeAgo(r.lastAt, now)}
                    </>
                  )}
                </div>
              </div>
              <FunnelBar row={r} className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto" />
              <div className="text-right">
                <div className="text-[13px] font-semibold tabular-nums">{r.converted}</div>
                <div className="font-mono text-[10.5px] text-muted-foreground">{cvr}% cvr</div>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
