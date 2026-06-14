"use client";

import { useState } from "react";
import Link from "next/link";
import { PersonaBadge, ChannelBadge } from "@/components/badges";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationPrevious,
  PaginationNext,
  PaginationEllipsis,
} from "@/components/ui/pagination";
import { TagChips } from "@/components/tag-chips";
import { inr, relativeDays, cn } from "@/lib/utils";
import type { Persona, Channel } from "@prisma/client";

export type CustomerRow = {
  id: string;
  name: string;
  email: string;
  persona: Persona;
  ltv: number;
  totalOrders: number;
  lastOrderDate: string | null; // ISO
  preferredChannel: Channel;
  tags: string[]; // derived in-memory (lib/tags/pipeline)
};

const PER_PAGE = 25;

/** 1 … current-1 current current+1 … total, collapsing with ellipses past 7 pages. */
function pageList(current: number, total: number): (number | "ellipsis")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const wanted = [1, total, current, current - 1, current + 1].filter((p) => p >= 1 && p <= total);
  const sorted = [...new Set(wanted)].sort((a, b) => a - b);
  const out: (number | "ellipsis")[] = [];
  let prev = 0;
  for (const p of sorted) {
    if (p - prev > 1) out.push("ellipsis");
    out.push(p);
    prev = p;
  }
  return out;
}

/** Customers table with client-side pagination (C5) over the already-loaded set (search/filter stay
 *  server-side via URL params; this component is keyed by them so the page resets on a new search). */
export function CustomersTable({ customers }: { customers: CustomerRow[] }) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(customers.length / PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const rows = customers.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE);

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Customer</TableHead>
              <TableHead>Persona</TableHead>
              <TableHead className="text-right">LTV</TableHead>
              <TableHead className="text-right">Orders</TableHead>
              <TableHead>Last order</TableHead>
              <TableHead>Prefers</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((c) => (
              <TableRow key={c.id} className="cursor-pointer">
                <TableCell>
                  <Link href={`/customers/${c.id}`} className="block">
                    <div className="font-medium">{c.name}</div>
                    <div className="text-xs text-muted-foreground">{c.email}</div>
                  </Link>
                  <TagChips tags={c.tags} max={4} className="mt-1.5" />
                </TableCell>
                <TableCell>
                  <Link href={`/customers/${c.id}`}>
                    <PersonaBadge persona={c.persona} />
                  </Link>
                </TableCell>
                <TableCell className="text-right font-medium tabular-nums">{inr(c.ltv)}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{c.totalOrders}</TableCell>
                <TableCell className="text-muted-foreground">
                  {relativeDays(c.lastOrderDate ? new Date(c.lastOrderDate) : null)}
                </TableCell>
                <TableCell>
                  <ChannelBadge channel={c.preferredChannel} />
                </TableCell>
              </TableRow>
            ))}
            {customers.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-16 text-center text-muted-foreground">
                  No customers match those filters.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {totalPages > 1 && (
        <Pagination>
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious
                href="#"
                onClick={(e) => {
                  e.preventDefault();
                  setPage((p) => Math.max(1, p - 1));
                }}
                className={cn("cursor-pointer", safePage === 1 && "pointer-events-none opacity-50")}
              />
            </PaginationItem>
            {pageList(safePage, totalPages).map((p, i) =>
              p === "ellipsis" ? (
                <PaginationItem key={`e${i}`}>
                  <PaginationEllipsis />
                </PaginationItem>
              ) : (
                <PaginationItem key={p}>
                  <PaginationLink
                    href="#"
                    isActive={p === safePage}
                    onClick={(e) => {
                      e.preventDefault();
                      setPage(p);
                    }}
                    className={cn("cursor-pointer", p === safePage && "border-primary bg-primary/10 text-primary")}
                  >
                    {p}
                  </PaginationLink>
                </PaginationItem>
              )
            )}
            <PaginationItem>
              <PaginationNext
                href="#"
                onClick={(e) => {
                  e.preventDefault();
                  setPage((p) => Math.min(totalPages, p + 1));
                }}
                className={cn("cursor-pointer", safePage === totalPages && "pointer-events-none opacity-50")}
              />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      )}
    </div>
  );
}
