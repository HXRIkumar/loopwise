import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight, Phone, IndianRupee, ShoppingBag, CalendarClock, Receipt, Send } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { canAccess } from "@/lib/scope-guard";
import { PageHeader } from "@/components/page-header";
import { PersonaBadge, ChannelBadge, CommStatusBadge } from "@/components/badges";
import { CustomerTagsEditor } from "@/components/customer-tags-editor";
import { deriveTags, mergeTags } from "@/lib/tags/pipeline";
import { Card } from "@/components/ui/card";
import { Stat } from "@/components/ui/stat";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { inr, relativeDays } from "@/lib/utils";

export const dynamic = "force-dynamic";

const day = (d: Date) =>
  d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export default async function CustomerDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: {
      orders: {
        orderBy: { createdAt: "desc" },
        include: { attributedCommunication: { select: { campaignId: true, campaign: { select: { name: true } } } } },
      },
    },
  });

  // employees only open customers they own (out of scope reads as not found)
  if (!customer || !(await canAccess("customer", id))) notFound();

  // Manual tags live in Customer.tags (additive migration). Read them guarded — if the column isn't
  // applied yet, fall back to none. Derived tags always compute in-memory.
  let persistedTags: string[] = [];
  try {
    const row = await prisma.customer.findUnique({ where: { id }, select: { tags: true } });
    persistedTags = row?.tags ?? [];
  } catch {
    persistedTags = [];
  }
  const allTags = mergeTags(deriveTags(customer), persistedTags);

  // Every campaign message this customer received, with the furthest stage it reached.
  const touches = await prisma.communication.findMany({
    where: { customerId: id },
    orderBy: { createdAt: "desc" },
    take: 12,
    select: {
      id: true,
      channel: true,
      status: true,
      createdAt: true,
      campaign: { select: { id: true, name: true } },
    },
  });
  const attributedTotal = customer.orders
    .filter((o) => o.attributedCommunicationId)
    .reduce((s, o) => s + o.amount, 0);

  return (
    <div>
      <PageHeader
        eyebrow={
          <>
            <Link href="/customers" className="hover:text-foreground">
              Customers
            </Link>
            <ChevronRight className="h-3 w-3" />
            <span>{customer.branch ?? "Profile"}</span>
          </>
        }
        title={customer.name}
        description={
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{customer.email}</span>
            <span className="inline-flex items-center gap-1">
              <Phone className="h-3.5 w-3.5" /> {customer.phone}
            </span>
          </span>
        }
      >
        <PersonaBadge persona={customer.persona} />
        <span className="text-xs text-muted-foreground">prefers</span>
        <ChannelBadge channel={customer.preferredChannel} />
      </PageHeader>

      <div className="space-y-6 px-4 py-6 sm:px-8 sm:py-8">
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <Stat icon={IndianRupee} label="Lifetime value" value={inr(customer.ltv)} />
          <Stat
            icon={ShoppingBag}
            label="Orders"
            value={customer.totalOrders}
            hint={attributedTotal ? `${inr(attributedTotal)} from campaigns` : "All organic"}
          />
          <Stat
            icon={CalendarClock}
            label="Last order"
            value={relativeDays(customer.lastOrderDate)}
            hint={customer.lastOrderDate ? day(customer.lastOrderDate) : undefined}
          />
          <Stat
            icon={Receipt}
            label="Average order"
            value={inr(customer.totalOrders ? customer.ltv / customer.totalOrders : 0)}
          />
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <section className="min-w-0 space-y-3 lg:col-span-2">
            <h2 className="text-sm font-semibold tracking-[-0.01em]">Order history</h2>
            <div className="overflow-x-auto rounded-xl border bg-card shadow-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Category</TableHead>
                    <TableHead>Where</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Attribution</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {customer.orders.map((o) => (
                    <TableRow key={o.id}>
                      <TableCell className="whitespace-nowrap text-muted-foreground">{day(o.createdAt)}</TableCell>
                      <TableCell>{o.category}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {o.channel === "ONLINE" ? "Online" : "In store"}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{inr(o.amount)}</TableCell>
                      <TableCell>
                        {o.attributedCommunication ? (
                          <Link
                            href={`/campaigns/${o.attributedCommunication.campaignId}`}
                            className="inline-flex max-w-[14rem] items-center gap-1.5 hover:underline"
                          >
                            <Badge variant="success">Campaign</Badge>
                            <span className="truncate text-xs text-muted-foreground">
                              {o.attributedCommunication.campaign.name}
                            </span>
                          </Link>
                        ) : (
                          <span className="text-xs text-muted-foreground">Organic</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                  {customer.orders.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={5} className="py-12 text-center text-muted-foreground">
                        No orders yet.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </section>

          <div className="min-w-0 space-y-6">
            <Card className="space-y-3 p-5">
              <h2 className="text-sm font-semibold tracking-[-0.01em]">Tags</h2>
              <CustomerTagsEditor customerId={customer.id} initialTags={allTags} />
              <p className="text-[11px] text-muted-foreground">
                Blue tags are derived from this customer&apos;s data; grey tags were added by hand.
              </p>
            </Card>

            <Card className="p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold tracking-[-0.01em]">
                <Send className="h-4 w-4 text-primary" /> Campaign messages
              </h2>
              {touches.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  No campaign has messaged this customer yet.
                </p>
              ) : (
                <ul className="mt-3 divide-y">
                  {touches.map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <Link
                          href={`/campaigns/${t.campaign.id}`}
                          className="block truncate text-[13px] font-medium hover:text-primary"
                        >
                          {t.campaign.name}
                        </Link>
                        <div className="font-mono text-[10.5px] text-muted-foreground">{day(t.createdAt)}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <ChannelBadge channel={t.channel} />
                        <CommStatusBadge status={t.status} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
