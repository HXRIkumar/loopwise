import { PageHeader } from "@/components/page-header";
import { PageHint } from "@/components/page-hint";
import { AnalyticsView } from "@/components/analytics-view";
import { getInsights } from "@/lib/analytics";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const insights = await getInsights();
  return (
    <div>
      <PageHeader
        title="Analytics"
        description="Funnel, channel performance, and attributed vs organic revenue."
      />
      <div className="p-4 sm:p-8">
        <div className="mb-4">
          <PageHint pageKey="analytics">
            Tip: these update as campaigns deliver — see which channel converts best for each segment.
          </PageHint>
        </div>
        <AnalyticsView {...insights} />
      </div>
    </div>
  );
}
