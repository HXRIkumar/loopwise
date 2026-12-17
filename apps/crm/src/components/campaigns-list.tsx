"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Users } from "lucide-react";
import { CampaignStatusBadge, ChannelBadge } from "@/components/badges";
import { LifecyclePips } from "@/components/campaign-lifecycle";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DateRangeFilter, type DateRange } from "@/components/date-range-filter";
import { relativeDays } from "@/lib/utils";
import type { Channel, CampaignStatus } from "@prisma/client";

export type CampaignRow = {
  id: string;
  name: string;
  goal: string;
  status: CampaignStatus;
  channel: Channel;
  audienceSize: number;
  createdAt: string; // ISO
};

/** Campaigns table with a client-side date-range filter over created date (C4). Presentational filter
 *  over the already-loaded list — no change to the data query. Rows open the campaign; on phones the
 *  table becomes a stacked list. */
export function CampaignsList({ campaigns }: { campaigns: CampaignRow[] }) {
  const router = useRouter();
  const [range, setRange] = useState<DateRange>({ from: null, to: null });

  const filtered = useMemo(() => {
    const from = range.from?.getTime() ?? null;
    const to = range.to?.getTime() ?? null;
    return campaigns.filter((c) => {
      const t = new Date(c.createdAt).getTime();
      if (from !== null && t < from) return false;
      if (to !== null && t > to) return false;
      return true;
    });
  }, [campaigns, range]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <DateRangeFilter onChange={setRange} />
        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
          {filtered.length} of {campaigns.length}
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card/60 p-10 text-center text-sm text-muted-foreground">
          No campaigns were created in this range. Pick a wider range above.
        </div>
      ) : (
        <>
          {/* phones: stacked list */}
          <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-card sm:hidden">
            {filtered.map((c) => (
              <li key={c.id}>
                <Link href={`/campaigns/${c.id}`} className="block space-y-2 px-4 py-3.5 active:bg-muted">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{c.name}</div>
                      <div className="line-clamp-1 text-xs text-muted-foreground">{c.goal}</div>
                    </div>
                    <CampaignStatusBadge status={c.status} />
                  </div>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground">
                    <ChannelBadge channel={c.channel} />
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Users className="h-3 w-3" /> {c.audienceSize}
                    </span>
                    <span className="ml-auto">{relativeDays(new Date(c.createdAt))}</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>

          {/* sm and up: table */}
          <div className="hidden overflow-hidden rounded-xl border bg-card shadow-card sm:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Campaign</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Channel</TableHead>
                  <TableHead className="text-right">Audience</TableHead>
                  <TableHead className="text-right">Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((c) => (
                  <TableRow
                    key={c.id}
                    className="group cursor-pointer"
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest("a")) return;
                      router.push(`/campaigns/${c.id}`);
                    }}
                  >
                    <TableCell className="max-w-[28rem]">
                      <Link href={`/campaigns/${c.id}`} className="block">
                        <div className="truncate font-medium group-hover:text-primary">{c.name}</div>
                        <div className="line-clamp-1 text-xs text-muted-foreground">{c.goal}</div>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col items-start gap-1.5">
                        <CampaignStatusBadge status={c.status} />
                        <LifecyclePips status={c.status} />
                      </div>
                    </TableCell>
                    <TableCell>
                      <ChannelBadge channel={c.channel} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{c.audienceSize.toLocaleString("en-IN")}</TableCell>
                    <TableCell className="text-right text-muted-foreground">
                      {relativeDays(new Date(c.createdAt))}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
