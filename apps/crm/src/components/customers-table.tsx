"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronUp, ChevronsUpDown } from "lucide-react";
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
import { prominentTags } from "@/lib/tags/pipeline";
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

type SortKey = "default" | "ltv";
type SortState = { key: SortKey; dir: "asc" | "desc" };

/** A sortable column header (hoisted to module scope so it isn't re-created each render). */
function SortHeader({
  label,
  sortKey,
  sort,
  onToggle,
  className,
}: {
  label: string;
  sortKey: Exclude<SortKey, "default">;
  sort: SortState;
  onToggle: (key: Exclude<SortKey, "default">) => void;
  className?: string;
}) {
  const active = sort.key === sortKey;
  const Icon = !active ? ChevronsUpDown : sort.dir === "desc" ? ChevronDown : ChevronUp;
  return (
    <TableHead className={className}>
      <button
        type="button"
        onClick={() => onToggle(sortKey)}
        className={cn(
          "inline-flex items-center gap-1 hover:text-foreground",
          active ? "text-foreground" : "text-muted-foreground"
        )}
      >
        {label}
        <Icon className={cn("h-3.5 w-3.5", !active && "opacity-50")} />
      </button>
    </TableHead>
  );
}

/** Initials avatar — a stable tint per name so the list scans quickly. */
const AVATAR_TINTS = [
  "bg-primary/10 text-primary",
  "bg-success/10 text-success",
  "bg-warning/12 text-warning",
  "bg-foreground/[0.06] text-foreground/70",
];
function Avatar({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  const tint = AVATAR_TINTS[[...name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % AVATAR_TINTS.length];
  return (
    <span
      aria-hidden
      className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold", tint)}
    >
      {initials}
    </span>
  );
}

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

/** Customers table with client-side pagination over the loaded set; LTV is sortable. Search/filter
 *  stay server-side via URL params; this component is keyed by them so the page resets on a new search.
 *  Rows show only the 2–3 most meaningful tags (+N); the full list lives on the customer detail page. */
export function CustomersTable({ customers }: { customers: CustomerRow[] }) {
  const router = useRouter();
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState>({ key: "default", dir: "desc" });

  const sorted = useMemo(() => {
    if (sort.key === "default") return customers;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...customers].sort((a, b) => (a.ltv - b.ltv) * dir);
  }, [customers, sort]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / PER_PAGE));
  const safePage = Math.min(page, totalPages);
  const rows = sorted.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE);

  function toggleSort(key: Exclude<SortKey, "default">) {
    setPage(1);
    setSort((s) =>
      s.key === key ? { key, dir: s.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" }
    );
  }

  return (
    <div className="space-y-4">
      {/* phones: stacked list */}
      <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-card sm:hidden">
        {rows.map((c) => (
          <li key={c.id}>
            <Link href={`/customers/${c.id}`} className="flex items-start gap-3 px-4 py-3.5 active:bg-muted">
              <Avatar name={c.name} />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{c.name}</div>
                    <div className="truncate text-xs text-muted-foreground">{c.email}</div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-sm font-semibold tabular-nums">{inr(c.ltv)}</div>
                    <div className="text-[11px] text-muted-foreground">{c.totalOrders} orders</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <PersonaBadge persona={c.persona} />
                  <ChannelBadge channel={c.preferredChannel} />
                </div>
              </div>
            </Link>
          </li>
        ))}
        {customers.length === 0 && (
          <li className="px-4 py-12 text-center text-sm text-muted-foreground">No customers match those filters.</li>
        )}
      </ul>

      {/* sm and up: table */}
      <div className="hidden overflow-hidden rounded-xl border bg-card shadow-card sm:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Customer</TableHead>
              <TableHead>Persona</TableHead>
              <SortHeader label="LTV" sortKey="ltv" sort={sort} onToggle={toggleSort} className="text-right" />
              <TableHead className="text-right">Orders</TableHead>
              <TableHead>Last order</TableHead>
              <TableHead>Prefers</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((c) => (
              <TableRow
                key={c.id}
                className="group cursor-pointer"
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest("a,button")) return;
                  router.push(`/customers/${c.id}`);
                }}
              >
                <TableCell>
                  <div className="flex items-start gap-3">
                    <Avatar name={c.name} />
                    <div className="min-w-0">
                      <Link href={`/customers/${c.id}`} className="block">
                        <div className="font-medium group-hover:text-primary">{c.name}</div>
                        <div className="text-xs text-muted-foreground">{c.email}</div>
                      </Link>
                      <TagChips tags={prominentTags(c.tags)} max={3} className="mt-1.5" />
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <PersonaBadge persona={c.persona} />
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
                  No customers match those filters. Clear the search or pick another persona.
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
