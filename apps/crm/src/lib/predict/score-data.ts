/**
 * Predictive scoring — DB loader. Mirrors opportunities-data.ts / learnings-data.ts: it does the
 * querying and hands real rows to the PURE scoreCustomer(). The dashboard "At-risk VIPs / High-intent"
 * widget and the /customers risk filter both go through here, so the numbers are grounded in real data.
 */
import { prisma } from "@/lib/prisma";
import { VIP_LTV } from "@/lib/tags/pipeline";
import { scoreCustomer, PURCHASE_HIGH, type ScoreInput } from "@/lib/predict/score";

/** Mean LTV over a set of customers — the cohort baseline for the monetary signal. */
export function cohortAvgLtv(customers: { ltv: number }[]): number {
  if (customers.length === 0) return 0;
  return Math.round(customers.reduce((sum, c) => sum + c.ltv, 0) / customers.length);
}

export type RiskSummary = {
  atRiskVips: number; // high churn band AND VIP-value (LTV ≥ VIP_LTV)
  highIntent: number; // purchaseLikelihood ≥ PURCHASE_HIGH
  scored: number; // total customers scored
  cohortAvgLtv: number;
};

/** Headline counts for the dashboard widget — scored across ALL customers for accuracy. */
export async function getRiskSummary(): Promise<RiskSummary> {
  const customers = await prisma.customer.findMany({
    select: { persona: true, ltv: true, totalOrders: true, lastOrderDate: true, createdAt: true },
  });
  const avg = cohortAvgLtv(customers);

  let atRiskVips = 0;
  let highIntent = 0;
  for (const c of customers) {
    const s = scoreCustomer(c as ScoreInput, { cohortAvgLtv: avg });
    if (s.churnBand === "high" && c.ltv >= VIP_LTV) atRiskVips++;
    if (s.purchaseLikelihood >= PURCHASE_HIGH) highIntent++;
  }

  return { atRiskVips, highIntent, scored: customers.length, cohortAvgLtv: avg };
}
