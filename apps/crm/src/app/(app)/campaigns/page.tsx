import Link from "next/link";
import { Plus, Inbox, Sparkles } from "lucide-react";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { CampaignsList } from "@/components/campaigns-list";
import { getSession } from "@/lib/session";
import { getDataScope, scopeFilter } from "@/lib/scope";

export const dynamic = "force-dynamic";

const SELECT = {
  id: true,
  name: true,
  goal: true,
  status: true,
  channel: true,
  audienceSize: true,
  createdAt: true,
} as const;

export default async function CampaignsPage() {
  // Scope to the session (employee → own campaigns; admin → all). ownerId is read guarded (omitted
  // by default); pre-migration it's null → employees see none, admin sees all.
  const scope = getDataScope(await getSession());
  let rows: (Prisma.CampaignGetPayload<{ select: typeof SELECT }> & { ownerId: string | null })[];
  try {
    rows = await prisma.campaign.findMany({ orderBy: { createdAt: "desc" }, select: { ...SELECT, ownerId: true } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2022") {
      rows = (await prisma.campaign.findMany({ orderBy: { createdAt: "desc" }, select: SELECT })).map((r) => ({ ...r, ownerId: null }));
    } else throw e;
  }
  const campaigns = scopeFilter(scope, rows);

  const byStatus = (s: string) => campaigns.filter((c) => c.status === s).length;
  const summary = [
    { label: "Proposed", n: byStatus("PROPOSED"), dot: "bg-primary" },
    { label: "Approved", n: byStatus("APPROVED"), dot: "bg-warning" },
    { label: "Sending", n: byStatus("SENDING"), dot: "bg-warning" },
    { label: "Completed", n: byStatus("COMPLETED"), dot: "bg-success" },
    { label: "Failed", n: byStatus("FAILED"), dot: "bg-destructive" },
  ].filter((s) => s.n > 0 || s.label !== "Failed");

  return (
    <div>
      <PageHeader
        title="Campaigns"
        description={scope.isAdmin ? "All campaigns across the company." : "Your campaigns. Create, fire, and track."}
      >
        <Button asChild variant="outline">
          <Link href="/loop">
            <Sparkles /> Ask Loop
          </Link>
        </Button>
        <Button asChild>
          <Link href="/campaigns/new">
            <Plus /> New campaign
          </Link>
        </Button>
      </PageHeader>

      <div className="space-y-5 px-4 py-6 sm:px-8 sm:py-8">
        {campaigns.length > 0 && (
          <dl className="flex flex-wrap gap-x-6 gap-y-2">
            {summary.map((s) => (
              <div key={s.label} className="flex items-center gap-2">
                <span aria-hidden className={`h-2 w-2 rounded-full ${s.dot}`} />
                <dt className="text-[13px] text-muted-foreground">{s.label}</dt>
                <dd className="text-[13px] font-semibold tabular-nums">{s.n}</dd>
              </div>
            ))}
          </dl>
        )}
        {campaigns.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-card/60 px-6 py-20 text-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl border bg-card shadow-xs">
              <Inbox className="h-5 w-5 text-muted-foreground" />
            </span>
            <p className="text-sm font-medium">No campaigns yet</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Build one yourself, or ask Loop to propose one from your customer data. Nothing sends until you approve it.
            </p>
            <div className="mt-1 flex gap-2">
              <Button asChild variant="outline">
                <Link href="/campaigns/new">
                  <Plus /> New campaign
                </Link>
              </Button>
              <Button asChild>
                <Link href="/loop">
                  <Sparkles /> Ask Loop
                </Link>
              </Button>
            </div>
          </div>
        ) : (
          <CampaignsList
            campaigns={campaigns.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() }))}
          />
        )}
      </div>
    </div>
  );
}
