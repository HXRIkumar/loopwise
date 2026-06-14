/**
 * Admin rollup — DB loader. Scores real customers (Item 5), maps each to a derived branch, joins in
 * their campaign-attributed revenue, and hands rows to the pure rollupBranches(). Reuses the existing
 * Prisma client + scoring — no fork.
 */
import { prisma } from "@/lib/prisma";
import { scoreCustomer } from "@/lib/predict/score";
import { cohortAvgLtv } from "@/lib/predict/score-data";
import { branchOf, rollupBranches, type AdminRollup, type BranchInput } from "@/lib/admin/rollup";

export type AdminData = AdminRollup & { campaignCount: number };

export async function getAdminRollup(): Promise<AdminData> {
  const [customers, attributed, campaignCount] = await Promise.all([
    prisma.customer.findMany({
      select: { id: true, persona: true, ltv: true, totalOrders: true, lastOrderDate: true, createdAt: true },
    }),
    prisma.order.groupBy({
      by: ["customerId"],
      where: { attributedCommunicationId: { not: null } },
      _sum: { amount: true },
    }),
    prisma.campaign.count(),
  ]);

  const revByCustomer = new Map(attributed.map((a) => [a.customerId, a._sum.amount ?? 0]));
  const avg = cohortAvgLtv(customers);

  const rows: BranchInput[] = customers.map((c) => ({
    branch: branchOf(c.id),
    ltv: c.ltv,
    atRisk: scoreCustomer(c, { cohortAvgLtv: avg }).churnBand === "high",
    attributedRevenue: revByCustomer.get(c.id) ?? 0,
  }));

  return { ...rollupBranches(rows), campaignCount };
}
