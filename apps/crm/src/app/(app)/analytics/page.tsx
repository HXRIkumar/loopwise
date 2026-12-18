import { PageHeader } from "@/components/page-header";
import { AnalyticsView } from "@/components/analytics-view";
import { getInsights } from "@/lib/analytics";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage() {
  const insights = await getInsights();
  return (
    <div>
      <PageHeader
        title="Analytics"
        description="What campaigns earned, which channels convert, and where customers drop off."
      />
      <div className="px-4 py-6 sm:px-8 sm:py-8">
        <AnalyticsView {...insights} />
      </div>
    </div>
  );
}
