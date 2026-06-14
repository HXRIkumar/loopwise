/**
 * NLP customer search — the STRUCTURED FILTER core (Item 6). PURE (no DB, no LLM), so it's
 * unit-testable. The honest architecture: the LLM only translates a natural-language query into this
 * strict JSON filter (see /api/customers/search); the actual matching is this deterministic code over
 * REAL customers (their tags from lib/tags + scores from lib/predict). No vector DB, no embeddings —
 * results are always real customers, and the interpreted filter is shown back to the user.
 */
import { z } from "zod";
import type { Persona } from "@prisma/client";
import { PERSONA_LABEL } from "@/lib/display";
import { inr } from "@/lib/utils";
import type { ChurnBand } from "@/lib/predict/score";

/** The ONLY shape the LLM may emit. `.strict()` rejects anything else; unknown → fallback search. */
export const SearchFilterSchema = z
  .object({
    personas: z.array(z.enum(["HIGH_SPENDER", "DORMANT", "NEW", "DISCOUNT_HUNTER", "BRAND_LOYAL"])).optional(),
    tagsAll: z.array(z.string().min(1).max(40)).max(10).optional(), // must have ALL of these tags
    tagsAny: z.array(z.string().min(1).max(40)).max(10).optional(), // must have AT LEAST ONE
    minLtv: z.number().int().min(0).optional(),
    maxLtv: z.number().int().min(0).optional(),
    inactiveDays: z.number().int().min(0).max(2000).optional(), // days since last order ≥ this
    orderCountEq: z.number().int().min(0).max(1000).optional(),
    churnBand: z.enum(["low", "medium", "high"]).optional(),
    minPurchaseLikelihood: z.number().min(0).max(1).optional(),
  })
  .strict();

export type SearchFilter = z.infer<typeof SearchFilterSchema>;

/** What the filter matches against — built in the route from real rows + their derived tags/scores. */
export type SearchableCustomer = {
  id: string;
  persona: Persona;
  ltv: number;
  totalOrders: number;
  daysSinceOrder: number | null;
  tags: string[];
  churnBand: ChurnBand;
  churnRisk: number;
  purchaseLikelihood: number;
};

export function isEmptyFilter(f: SearchFilter): boolean {
  return Object.values(f).every((v) => v == null || (Array.isArray(v) && v.length === 0));
}

function matches(c: SearchableCustomer, f: SearchFilter): boolean {
  if (f.personas?.length && !f.personas.includes(c.persona)) return false;
  if (f.tagsAll?.length && !f.tagsAll.every((t) => c.tags.includes(t))) return false;
  if (f.tagsAny?.length && !f.tagsAny.some((t) => c.tags.includes(t))) return false;
  if (f.minLtv != null && c.ltv < f.minLtv) return false;
  if (f.maxLtv != null && c.ltv > f.maxLtv) return false;
  if (f.orderCountEq != null && c.totalOrders !== f.orderCountEq) return false;
  if (f.churnBand != null && c.churnBand !== f.churnBand) return false;
  if (f.minPurchaseLikelihood != null && c.purchaseLikelihood < f.minPurchaseLikelihood) return false;
  if (f.inactiveDays != null) {
    // "inactive ≥ N days": never-ordered counts as inactive; otherwise needs daysSinceOrder ≥ N
    if (c.daysSinceOrder != null && c.daysSinceOrder < f.inactiveDays) return false;
  }
  return true;
}

/**
 * Filter + rank by relevance to the query's intent (documented):
 *   purchase-intent query → rank by purchaseLikelihood; churn query → by churnRisk; else by LTV.
 * Stable, deterministic, and grounded — every returned row is a real customer that matched.
 */
export function applySearchFilter(rows: SearchableCustomer[], f: SearchFilter): SearchableCustomer[] {
  const matched = rows.filter((c) => matches(c, f));
  const rank: (c: SearchableCustomer) => number =
    f.minPurchaseLikelihood != null
      ? (c) => c.purchaseLikelihood
      : f.churnBand != null
        ? (c) => c.churnRisk
        : (c) => c.ltv;
  return [...matched].sort((a, b) => rank(b) - rank(a));
}

/** Transparency string shown to the user: "Interpreted as: …". Empty filter → a clear note. */
export function describeSearchFilter(f: SearchFilter): string {
  if (isEmptyFilter(f)) return "no structured filters";
  const parts: string[] = [];
  if (f.personas?.length) parts.push(`persona = ${f.personas.map((p) => PERSONA_LABEL[p]).join(" / ")}`);
  if (f.tagsAll?.length) parts.push(`tags (all) = ${f.tagsAll.join(", ")}`);
  if (f.tagsAny?.length) parts.push(`tags (any) = ${f.tagsAny.join(", ")}`);
  if (f.churnBand) parts.push(`churn risk = ${f.churnBand}`);
  if (f.minPurchaseLikelihood != null)
    parts.push(`purchase likelihood ≥ ${Math.round(f.minPurchaseLikelihood * 100)}%`);
  if (f.minLtv != null) parts.push(`LTV ≥ ${inr(f.minLtv)}`);
  if (f.maxLtv != null) parts.push(`LTV ≤ ${inr(f.maxLtv)}`);
  if (f.inactiveDays != null) parts.push(`inactive ≥ ${f.inactiveDays}d`);
  if (f.orderCountEq != null) parts.push(`orders = ${f.orderCountEq}`);
  return parts.join(" · ");
}
