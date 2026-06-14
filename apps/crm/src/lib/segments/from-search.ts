/**
 * Save-an-NLP-search-as-a-Segment (Part 5) — PURE mapping, unit-tested. The Segment model stores a
 * re-resolvable SegmentFilter (the same shape the builder + agent use — reused, not forked). The NLP
 * SearchFilter is richer (tags + predictive scores), so we map what the SegmentFilter can express
 * (persona / LTV / recency / order count / branch) and record the rest (tags, churn band, purchase
 * likelihood) in the description so the original intent is preserved + transparent.
 */
import type { SearchFilter } from "@/lib/search/filter";
import type { SegmentFilter } from "@/lib/segment";
import type { BranchName } from "@/lib/branch";
import { PERSONA_LABEL } from "@/lib/display";

export type SearchToSegment = {
  segmentFilter: SegmentFilter;
  unmapped: string[]; // tag/score constraints that the SegmentFilter can't re-resolve (kept in the note)
};

export function searchToSegmentFilter(filter: SearchFilter, branch?: BranchName): SearchToSegment {
  const segmentFilter: SegmentFilter = {};
  if (filter.personas?.length) segmentFilter.personas = filter.personas;
  if (filter.minLtv != null) segmentFilter.minLtv = filter.minLtv;
  if (filter.maxLtv != null) segmentFilter.maxLtv = filter.maxLtv;
  if (filter.inactiveDays != null) segmentFilter.minDaysSinceOrder = filter.inactiveDays;
  if (filter.orderCountEq != null) {
    segmentFilter.minOrders = filter.orderCountEq;
    segmentFilter.maxOrders = filter.orderCountEq;
  }
  if (branch) segmentFilter.branch = branch;

  const unmapped: string[] = [];
  if (filter.tagsAll?.length) unmapped.push(`tags (all): ${filter.tagsAll.join(", ")}`);
  if (filter.tagsAny?.length) unmapped.push(`tags (any): ${filter.tagsAny.join(", ")}`);
  if (filter.churnBand) unmapped.push(`churn risk: ${filter.churnBand}`);
  if (filter.minPurchaseLikelihood != null)
    unmapped.push(`purchase likelihood ≥ ${Math.round(filter.minPurchaseLikelihood * 100)}%`);

  return { segmentFilter, unmapped };
}

/** A clean, prefilled segment name from the NL query. */
export function suggestSegmentName(query: string): string {
  const trimmed = query.trim().replace(/\s+/g, " ").replace(/\?+$/, "");
  if (!trimmed) return "Saved search";
  const name = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return name.length > 60 ? name.slice(0, 57).trimEnd() + "…" : name;
}

/** Description that preserves the original NL query, the interpreted filter, and any unmapped intent. */
export function buildSegmentDescription(query: string, interpreted: string, unmapped: string[]): string {
  const parts = [`Saved from search: “${query.trim()}”.`, `Interpreted as: ${interpreted}.`];
  if (unmapped.length) {
    parts.push(`Note — tag/score constraints recorded but not re-resolved by the segment filter: ${unmapped.join("; ")}.`);
  }
  return parts.join(" ");
}

/** Human label for a persona list (used in the save dialog summary). */
export function personaSummary(filter: SegmentFilter): string {
  if (!filter.personas?.length) return "All personas";
  return filter.personas.map((p) => PERSONA_LABEL[p]).join(" / ");
}
