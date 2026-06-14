"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CampaignStatusBadge, ChannelBadge } from "@/components/badges";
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
 *  over the already-loaded list — no change to the data query (lower risk; noted in BUILD-LOG). */
export function CampaignsList({ campaigns }: { campaigns: CampaignRow[] }) {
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
        <span className="text-xs tabular-nums text-muted-foreground">
          {filtered.length} of {campaigns.length}
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-card/40 p-8 text-center text-sm text-muted-foreground">
          No campaigns created in this range.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Campaign</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Channel</TableHead>
                <TableHead className="text-right">Audience</TableHead>
                <TableHead>Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((c) => (
                <TableRow key={c.id}>
                  <TableCell>
                    <Link href={`/campaigns/${c.id}`} className="block">
                      <div className="font-medium">{c.name}</div>
                      <div className="line-clamp-1 text-xs text-muted-foreground">{c.goal}</div>
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Link href={`/campaigns/${c.id}`}>
                      <CampaignStatusBadge status={c.status} />
                    </Link>
                  </TableCell>
                  <TableCell>
                    <ChannelBadge channel={c.channel} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{c.audienceSize}</TableCell>
                  <TableCell className="text-muted-foreground">{relativeDays(new Date(c.createdAt))}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
