/**
 * Personalization context (Item 8) — pulls REAL CRM signals for a segment so generated copy can be
 * grounded in what the audience actually buys, not generic fluff. Returns the structured context AND
 * a brief line for the LLM; the route returns the structured part to the UI so the injected context
 * is shown transparently (no hidden prompt-stuffing, nothing fabricated).
 */
import type { Persona } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { deriveTags } from "@/lib/tags/pipeline";
import { PERSONA_LABEL } from "@/lib/display";
import { inr } from "@/lib/utils";

export type SegmentContext = {
  personaLabel: string | null;
  customerCount: number;
  avgLtv: number;
  topCategories: { category: string; orders: number }[];
  topTags: string[];
};

export async function getSegmentContext(persona?: Persona): Promise<SegmentContext> {
  const where = persona ? { persona } : {};

  const [agg, cats, sample] = await Promise.all([
    prisma.customer.aggregate({ where, _count: true, _avg: { ltv: true } }),
    prisma.order.groupBy({
      by: ["category"],
      where: persona ? { customer: { persona } } : {},
      _count: { category: true },
      orderBy: { _count: { category: "desc" } },
      take: 3,
    }),
    prisma.customer.findMany({
      where,
      take: 60,
      orderBy: { ltv: "desc" },
      select: { persona: true, ltv: true, totalOrders: true, lastOrderDate: true },
    }),
  ]);

  const tally = new Map<string, number>();
  for (const c of sample) for (const t of deriveTags(c)) tally.set(t, (tally.get(t) ?? 0) + 1);
  const topTags = [...tally.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([t]) => t);

  return {
    personaLabel: persona ? PERSONA_LABEL[persona] : null,
    customerCount: agg._count,
    avgLtv: Math.round(agg._avg.ltv ?? 0),
    topCategories: cats.map((c) => ({ category: c.category, orders: c._count.category })),
    topTags,
  };
}

/** A compact, factual brief line for the LLM to weave in (never invents — only what's measured). */
export function contextBrief(ctx: SegmentContext): string {
  const parts: string[] = [];
  if (ctx.topCategories.length)
    parts.push(`top categories they buy: ${ctx.topCategories.map((c) => c.category).join(", ")}`);
  if (ctx.topTags.length) parts.push(`audience traits: ${ctx.topTags.join(", ")}`);
  if (ctx.customerCount) parts.push(`${ctx.customerCount} customers, avg LTV ${inr(ctx.avgLtv)}`);
  return parts.length
    ? `Real StyleArc audience context to weave in naturally (do not list it verbatim): ${parts.join("; ")}.`
    : "";
}
