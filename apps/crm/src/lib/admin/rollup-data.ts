/**
 * Admin rollup — DB loader (Part C). Builds the admin-only company view: per-EMPLOYEE leaderboard
 * (customers / LTV / campaigns / at-risk / attributed revenue, by ownerId → User), company totals,
 * and a heuristic forecast (projected at-risk revenue + expected conversions from the predictive
 * scores). Resilient to the ownerId column not being migrated yet (everything reads as unassigned).
 */
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { scoreCustomer, PURCHASE_HIGH } from "@/lib/predict/score";
import { cohortAvgLtv } from "@/lib/predict/score-data";
import { rollupEmployees, type EmployeeStat } from "@/lib/admin/rollup";

const CUST_FIELDS = {
  id: true,
  ltv: true,
  persona: true,
  totalOrders: true,
  lastOrderDate: true,
  createdAt: true,
} as const;

type CustWithOwner = Prisma.CustomerGetPayload<{ select: typeof CUST_FIELDS }> & { ownerId: string | null };

export type CompanyTotals = { customers: number; totalLtv: number; campaigns: number; atRisk: number; attributedRevenue: number };
export type AdminForecast = { atRiskRevenue: number; atRiskCustomers: number; expectedConversions: number; highIntent: number };
export type AdminData = { employees: EmployeeStat[]; totals: CompanyTotals; forecast: AdminForecast };

function missing(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2022";
}

export async function getAdminRollup(): Promise<AdminData> {
  const [users, attributed] = await Promise.all([
    prisma.user.findMany({ select: { id: true, name: true, email: true, role: true } }).catch(() => []),
    prisma.order.groupBy({ by: ["customerId"], where: { attributedCommunicationId: { not: null } }, _sum: { amount: true } }),
  ]);

  let customers: CustWithOwner[];
  try {
    customers = await prisma.customer.findMany({ select: { ...CUST_FIELDS, ownerId: true } });
  } catch (e) {
    if (!missing(e)) throw e;
    customers = (await prisma.customer.findMany({ select: CUST_FIELDS })).map((c) => ({ ...c, ownerId: null }));
  }

  let campaignOwners: { ownerId: string | null }[];
  try {
    campaignOwners = await prisma.campaign.findMany({ select: { ownerId: true } });
  } catch (e) {
    if (!missing(e)) throw e;
    campaignOwners = (await prisma.campaign.findMany({ select: { id: true } })).map(() => ({ ownerId: null }));
  }

  const revByCustomer = new Map(attributed.map((a) => [a.customerId, a._sum.amount ?? 0]));
  const avg = cohortAvgLtv(customers);

  // Seed every EMPLOYEE so they appear on the leaderboard even with zero owned data.
  const byOwner = new Map<string, EmployeeStat>();
  for (const u of users) {
    if (u.role === "EMPLOYEE")
      byOwner.set(u.id, { userId: u.id, name: u.name, email: u.email, customers: 0, totalLtv: 0, campaigns: 0, atRisk: 0, attributedRevenue: 0 });
  }

  const totals: CompanyTotals = { customers: customers.length, totalLtv: 0, campaigns: campaignOwners.length, atRisk: 0, attributedRevenue: 0 };
  const forecast: AdminForecast = { atRiskRevenue: 0, atRiskCustomers: 0, expectedConversions: 0, highIntent: 0 };
  let expected = 0;

  for (const c of customers) {
    const s = scoreCustomer(c, { cohortAvgLtv: avg });
    const atRisk = s.churnBand === "high";
    const rev = revByCustomer.get(c.id) ?? 0;
    totals.totalLtv += c.ltv;
    totals.attributedRevenue += rev;
    if (atRisk) {
      totals.atRisk += 1;
      forecast.atRiskCustomers += 1;
      forecast.atRiskRevenue += c.ltv;
    }
    expected += s.purchaseLikelihood;
    if (s.purchaseLikelihood >= PURCHASE_HIGH) forecast.highIntent += 1;

    const e = c.ownerId ? byOwner.get(c.ownerId) : undefined;
    if (e) {
      e.customers += 1;
      e.totalLtv += c.ltv;
      e.attributedRevenue += rev;
      if (atRisk) e.atRisk += 1;
    }
  }
  for (const cm of campaignOwners) {
    const e = cm.ownerId ? byOwner.get(cm.ownerId) : undefined;
    if (e) e.campaigns += 1;
  }
  forecast.expectedConversions = Math.round(expected);

  const { employees } = rollupEmployees([...byOwner.values()]);
  return { employees, totals, forecast };
}
