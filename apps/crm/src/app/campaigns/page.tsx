import Link from "next/link";
import { Plus, Inbox } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/page-header";
import { PageHint } from "@/components/page-hint";
import { Button } from "@/components/ui/button";
import { CampaignsList } from "@/components/campaigns-list";

export const dynamic = "force-dynamic";

export default async function CampaignsPage() {
  const campaigns = await prisma.campaign.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      goal: true,
      status: true,
      channel: true,
      audienceSize: true,
      createdAt: true,
    },
  });

  return (
    <div>
      <PageHeader
        title="Campaigns"
        description="Create, fire, and track campaigns — or let Loop propose one for you."
      >
        <Button asChild>
          <Link href="/campaigns/new">
            <Plus /> New campaign
          </Link>
        </Button>
      </PageHeader>

      <div className="p-4 sm:p-8">
        <div className="mb-4">
          <PageHint pageKey="campaigns">
            Tip: tap <strong>＋ New campaign</strong> to build one — or ask{" "}
            <Link href="/loop" className="font-medium text-primary underline-offset-2 hover:underline">
              Loop
            </Link>{" "}
            to propose a full campaign. Generate on-brand creative in the{" "}
            <Link href="/studio" className="font-medium text-primary underline-offset-2 hover:underline">
              Content Studio
            </Link>
            .
          </PageHint>
        </div>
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
