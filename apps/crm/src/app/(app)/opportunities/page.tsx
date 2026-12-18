import Link from "next/link";
import { ChevronRight, Sparkles } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { OpportunityCard } from "@/components/opportunity-card";
import { getOpportunities } from "@/lib/opportunities-data";

export const dynamic = "force-dynamic";

export default async function OpportunitiesPage() {
  const all = await getOpportunities().catch(() => []);
  const open = all.filter((o) => o.status === "open");
  const past = all.filter((o) => o.status !== "open"); // in_progress + addressed, history

  return (
    <div>
      <PageHeader
        eyebrow={
          <>
            <Link href="/" className="hover:text-foreground">
              Dashboard
            </Link>
            <ChevronRight className="h-3 w-3" />
            <span>Loop suggests</span>
          </>
        }
        title="Opportunities"
        description="Everything Loop has spotted — fresh ones to act on, and the ones you've already addressed."
      />
      <div className="space-y-8 px-4 py-6 sm:px-8 sm:py-8">
        {all.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              You&apos;re all caught up — Loop will surface new opportunities as customer behaviour changes.
            </CardContent>
          </Card>
        ) : (
          <>
            <section className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Sparkles className="h-4 w-4 text-primary" /> Open — act on these now
              </div>
              {open.length > 0 ? (
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {open.map((o) => (
                    <OpportunityCard key={o.id} o={o} />
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No open opportunities right now — you&apos;re on top of your segments.
                </p>
              )}
            </section>

            {past.length > 0 && (
              <section className="space-y-3">
                <div className="text-sm font-semibold text-muted-foreground">Previously spotted</div>
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {past.map((o) => (
                    <OpportunityCard key={o.id} o={o} />
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
