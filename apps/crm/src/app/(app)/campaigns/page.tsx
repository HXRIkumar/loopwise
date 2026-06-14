import Link from "next/link";
import { Plus, Inbox } from "lucide-react";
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

  return (
    <div>
      <PageHeader
        title="Campaigns"
        description={scope.isAdmin ? "All campaigns across the company." : "Your campaigns — create, fire, and track."}
      >
        <Button asChild>
          <Link href="/campaigns/new">
            <Plus /> New campaign
          </Link>
        </Button>
      </PageHeader>

      <div className="p-4 sm:p-8">
        {campaigns.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-card/40 py-20 text-center">
            <Inbox className="h-8 w-8 text-muted-foreground" />
            <div className="text-sm text-muted-foreground">
              No campaigns yet. Build one manually, or let{" "}
              <Link href="/loop" className="font-medium text-primary hover:underline">
                Loop
              </Link>{" "}
              propose one.
            </div>
            <Button asChild variant="outline" className="mt-1">
              <Link href="/campaigns/new">
                <Plus /> New campaign
              </Link>
            </Button>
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
