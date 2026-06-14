/**
 * Trigger PROPOSALS — DB loader. Mirrors opportunities-data.ts: it queries real customers, scores
 * them (Item 5), buckets them into the rule cohorts, reuses the learning loop's `recommendChannel`
 * for the channel pick, and hands aggregate signals to the PURE evaluateTriggers(). Nothing here
 * sends anything — it only prepares proposals a human approves.
 */
import type { Persona } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { VIP_LTV, MID_LTV } from "@/lib/tags/pipeline";
import { scoreCustomer, PURCHASE_HIGH } from "@/lib/predict/score";
import { cohortAvgLtv } from "@/lib/predict/score-data";
import { getCampaignLearnings } from "@/lib/learnings-data";
import { recommendChannel } from "@/lib/learnings";
import { CHANNEL_LABEL } from "@/lib/display";
import { evaluateTriggers, type TriggerKind, type TriggerSignal, type TriggerSuggestion } from "@/lib/triggers/rules";

type Bucket = { count: number; value: number };

export async function getTriggers(): Promise<TriggerSuggestion[]> {
  const [customers, learnings] = await Promise.all([
    prisma.customer.findMany({
      select: { persona: true, ltv: true, totalOrders: true, lastOrderDate: true, createdAt: true },
    }),
    getCampaignLearnings().catch(() => null),
  ]);

  const avg = cohortAvgLtv(customers);
  const buckets: Record<TriggerKind, Bucket> = {
    "vip-churn-winback": { count: 0, value: 0 },
    "new-highintent-second-purchase": { count: 0, value: 0 },
    "highvalue-lapsing-reengage": { count: 0, value: 0 },
    "loyal-highintent-reward": { count: 0, value: 0 },
  };

  for (const c of customers) {
    const s = scoreCustomer(c, { cohortAvgLtv: avg });
    const highChurn = s.churnBand === "high";
    const highIntent = s.purchaseLikelihood >= PURCHASE_HIGH;

    if (highChurn && c.ltv >= VIP_LTV) add(buckets["vip-churn-winback"], c.ltv);
    else if (highChurn && c.ltv >= MID_LTV) add(buckets["highvalue-lapsing-reengage"], c.ltv);

    if (highIntent && c.persona === "NEW") add(buckets["new-highintent-second-purchase"], c.ltv);
    if (highIntent && c.persona === "BRAND_LOYAL") add(buckets["loyal-highintent-reward"], c.ltv);
  }

  // Channel recommendation per rule's dominant persona — reuse the learning loop (never re-derived).
  const rec = (persona?: Persona) => {
    if (!learnings) return { label: null as string | null, reason: null as string | null };
    const r = recommendChannel(learnings, persona ? { persona } : undefined);
    return { label: r.channel ? CHANNEL_LABEL[r.channel] : null, reason: r.channel ? r.reason : null };
  };
  const vipRec = rec("HIGH_SPENDER");
  const newRec = rec("NEW");
  const midRec = rec(); // mixed personas → overall best
  const loyalRec = rec("BRAND_LOYAL");

  const signals: Partial<Record<TriggerKind, TriggerSignal>> = {
    "vip-churn-winback": toSignal(buckets["vip-churn-winback"], vipRec),
    "new-highintent-second-purchase": toSignal(buckets["new-highintent-second-purchase"], newRec),
    "highvalue-lapsing-reengage": toSignal(buckets["highvalue-lapsing-reengage"], midRec),
    "loyal-highintent-reward": toSignal(buckets["loyal-highintent-reward"], loyalRec),
  };

  return evaluateTriggers(signals);
}

function add(b: Bucket, ltv: number) {
  b.count += 1;
  b.value += ltv;
}

function toSignal(b: Bucket, rec: { label: string | null; reason: string | null }): TriggerSignal {
  return { count: b.count, value: b.value, channelLabel: rec.label, channelReason: rec.reason };
}
