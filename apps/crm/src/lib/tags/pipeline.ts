/**
 * Tag derivation — PURE (no DB), so it's unit-testable and runs in-memory at read time. Tags are
 * computed from the customer's REAL denormalized fields (the same rollups the list already loads),
 * so search/scoring/triggers work even before the additive Customer.tags column is migrated.
 *
 * Four families:
 *  - persona:  high-spender | dormant | new | discount-hunter | brand-loyal   (from Customer.persona — not re-derived)
 *  - recency:  active-30d (≤30d) | lapsed-90d (31–90d) | dormant-180d (>90d)  (from lastOrderDate)
 *  - value:    vip (LTV ≥ ₹50,000) | mid-value (₹10,000–49,999) | low-value (< ₹10,000)
 *  - behavior: repeat-buyer (>1 order) | one-order (==1 order)
 */
import type { Customer, Persona } from "@prisma/client";

// LTV thresholds in whole ₹ (documented).
export const VIP_LTV = 50_000;
export const MID_LTV = 10_000;

const DAY_MS = 86_400_000;

const PERSONA_TAG: Record<Persona, string> = {
  HIGH_SPENDER: "high-spender",
  DORMANT: "dormant",
  NEW: "new",
  DISCOUNT_HUNTER: "discount-hunter",
  BRAND_LOYAL: "brand-loyal",
};

/** Every slug deriveTags can emit — used to keep manual tags separate from derived ones on backfill. */
export const DERIVED_TAG_SLUGS: ReadonlySet<string> = new Set([
  ...Object.values(PERSONA_TAG),
  "active-30d",
  "lapsed-90d",
  "dormant-180d",
  "vip",
  "mid-value",
  "low-value",
  "repeat-buyer",
  "one-order",
]);

/** The denormalized fields deriveTags needs (a structural subset of Customer). */
export type TaggableCustomer = Pick<Customer, "persona" | "ltv" | "totalOrders" | "lastOrderDate">;

export function deriveTags(customer: TaggableCustomer, now: Date = new Date()): string[] {
  const tags: string[] = [];

  tags.push(PERSONA_TAG[customer.persona]);

  if (customer.lastOrderDate) {
    const days = (now.getTime() - new Date(customer.lastOrderDate).getTime()) / DAY_MS;
    if (days <= 30) tags.push("active-30d");
    else if (days <= 90) tags.push("lapsed-90d");
    else tags.push("dormant-180d");
  }

  if (customer.ltv >= VIP_LTV) tags.push("vip");
  else if (customer.ltv >= MID_LTV) tags.push("mid-value");
  else tags.push("low-value");

  if (customer.totalOrders > 1) tags.push("repeat-buyer");
  else if (customer.totalOrders === 1) tags.push("one-order");

  return tags;
}

/** Merge derived + manual tags for display (manual = anything not in DERIVED_TAG_SLUGS), de-duped. */
export function mergeTags(derived: string[], persisted: string[] = []): string[] {
  const manual = persisted.filter((t) => !DERIVED_TAG_SLUGS.has(t));
  return Array.from(new Set([...derived, ...manual]));
}

const PERSONA_TAGS: ReadonlySet<string> = new Set(Object.values(PERSONA_TAG));
const VALUE_TAGS: ReadonlySet<string> = new Set(["vip", "mid-value", "low-value"]);
const RECENCY_TAGS: ReadonlySet<string> = new Set(["active-30d", "lapsed-90d", "dormant-180d"]);

/**
 * Reorder tags by meaningfulness for a compact customer row (persona → value → recency → behavior →
 * manual), stable within a group. Paired with a small `max` in the chip UI this shows the 2–3 most
 * meaningful tags + a "+N" overflow, instead of a wall. The detail page still shows the full list.
 */
export function prominentTags(tags: string[]): string[] {
  const rank = (t: string) =>
    PERSONA_TAGS.has(t) ? 0 : VALUE_TAGS.has(t) ? 1 : RECENCY_TAGS.has(t) ? 2 : DERIVED_TAG_SLUGS.has(t) ? 3 : 4;
  return tags
    .map((t, i) => ({ t, i, r: rank(t) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.t);
}
