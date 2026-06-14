import { describe, it, expect } from "vitest";
import {
  applySearchFilter,
  describeSearchFilter,
  isEmptyFilter,
  SearchFilterSchema,
  type SearchableCustomer,
} from "./filter";

function c(overrides: Partial<SearchableCustomer> & { id: string }): SearchableCustomer {
  return {
    persona: "BRAND_LOYAL",
    ltv: 20_000,
    totalOrders: 3,
    daysSinceOrder: 20,
    tags: ["brand-loyal", "mid-value", "repeat-buyer", "active-30d"],
    churnBand: "low",
    churnRisk: 0.2,
    purchaseLikelihood: 0.5,
    ...overrides,
  };
}

const ROWS: SearchableCustomer[] = [
  c({ id: "vip-dormant", persona: "HIGH_SPENDER", ltv: 80_000, totalOrders: 1, daysSinceOrder: 200, tags: ["high-spender", "vip", "one-order", "dormant-180d"], churnBand: "high", churnRisk: 0.82, purchaseLikelihood: 0.1 }),
  c({ id: "new-intent", persona: "NEW", ltv: 6_000, totalOrders: 1, daysSinceOrder: 10, tags: ["new", "low-value", "one-order", "active-30d"], churnBand: "low", churnRisk: 0.25, purchaseLikelihood: 0.78 }),
  c({ id: "loyal-active", persona: "BRAND_LOYAL", ltv: 45_000, totalOrders: 9, daysSinceOrder: 12, tags: ["brand-loyal", "mid-value", "repeat-buyer", "active-30d"], churnBand: "low", churnRisk: 0.15, purchaseLikelihood: 0.7 }),
  c({ id: "vip-atrisk", persona: "HIGH_SPENDER", ltv: 120_000, totalOrders: 4, daysSinceOrder: 150, tags: ["high-spender", "vip", "repeat-buyer", "dormant-180d"], churnBand: "high", churnRisk: 0.7, purchaseLikelihood: 0.2 }),
  c({ id: "never", persona: "NEW", ltv: 0, totalOrders: 0, daysSinceOrder: null, tags: ["new", "low-value"], churnBand: "medium", churnRisk: 0.5, purchaseLikelihood: 0.2 }),
];

describe("applySearchFilter — individual predicates", () => {
  it("filters by persona", () => {
    const r = applySearchFilter(ROWS, { personas: ["HIGH_SPENDER"] });
    expect(r.map((x) => x.id).sort()).toEqual(["vip-atrisk", "vip-dormant"]);
  });

  it("tagsAll requires every tag; tagsAny requires at least one", () => {
    expect(applySearchFilter(ROWS, { tagsAll: ["vip", "dormant-180d"] }).map((x) => x.id).sort()).toEqual([
      "vip-atrisk",
      "vip-dormant",
    ]);
    expect(applySearchFilter(ROWS, { tagsAny: ["one-order"] }).map((x) => x.id).sort()).toEqual([
      "new-intent",
      "vip-dormant",
    ]);
  });

  it("filters by LTV bounds", () => {
    expect(applySearchFilter(ROWS, { minLtv: 50_000 }).map((x) => x.id).sort()).toEqual([
      "vip-atrisk",
      "vip-dormant",
    ]);
    expect(applySearchFilter(ROWS, { maxLtv: 1 }).map((x) => x.id)).toEqual(["never"]);
  });

  it("orderCountEq matches exact order count", () => {
    expect(applySearchFilter(ROWS, { orderCountEq: 1 }).map((x) => x.id).sort()).toEqual([
      "new-intent",
      "vip-dormant",
    ]);
  });

  it("churnBand filter", () => {
    expect(applySearchFilter(ROWS, { churnBand: "high" }).map((x) => x.id).sort()).toEqual([
      "vip-atrisk",
      "vip-dormant",
    ]);
  });

  it("minPurchaseLikelihood filter", () => {
    expect(applySearchFilter(ROWS, { minPurchaseLikelihood: 0.7 }).map((x) => x.id).sort()).toEqual([
      "loyal-active",
      "new-intent",
    ]);
  });

  it("inactiveDays counts a never-ordered customer as inactive and excludes the recently active", () => {
    const r = applySearchFilter(ROWS, { inactiveDays: 90 }).map((x) => x.id).sort();
    expect(r).toEqual(["never", "vip-atrisk", "vip-dormant"]);
  });
});

describe("applySearchFilter — combined intent + ranking", () => {
  it("'dormant high spenders who bought once' → VIP one-order at-risk only", () => {
    const r = applySearchFilter(ROWS, { personas: ["HIGH_SPENDER"], orderCountEq: 1, inactiveDays: 90 });
    expect(r.map((x) => x.id)).toEqual(["vip-dormant"]);
  });

  it("ranks by churnRisk when the query is about churn", () => {
    const r = applySearchFilter(ROWS, { churnBand: "high" });
    expect(r.map((x) => x.id)).toEqual(["vip-dormant", "vip-atrisk"]); // 0.82 > 0.70
  });

  it("ranks by purchaseLikelihood when the query is about intent", () => {
    const r = applySearchFilter(ROWS, { minPurchaseLikelihood: 0.5 });
    expect(r[0].id).toBe("new-intent"); // 0.78 highest
  });

  it("ranks by LTV otherwise", () => {
    const r = applySearchFilter(ROWS, { personas: ["HIGH_SPENDER"] });
    expect(r.map((x) => x.id)).toEqual(["vip-atrisk", "vip-dormant"]); // 120k > 80k
  });
});

describe("schema + describe", () => {
  it("rejects unknown keys (so junk LLM output falls back)", () => {
    expect(SearchFilterSchema.safeParse({ foo: 1 }).success).toBe(false);
    expect(SearchFilterSchema.safeParse({ churnBand: "high" }).success).toBe(true);
    expect(SearchFilterSchema.safeParse({ churnBand: "extreme" }).success).toBe(false);
  });

  it("isEmptyFilter detects a no-op filter", () => {
    expect(isEmptyFilter({})).toBe(true);
    expect(isEmptyFilter({ tagsAll: [] })).toBe(true);
    expect(isEmptyFilter({ churnBand: "high" })).toBe(false);
  });

  it("describeSearchFilter is human-readable and cites the constraints", () => {
    const s = describeSearchFilter({ personas: ["HIGH_SPENDER"], churnBand: "high", minLtv: 50_000 });
    expect(s).toMatch(/High Spender/);
    expect(s).toMatch(/churn risk = high/);
    expect(s).toMatch(/LTV ≥/);
    expect(describeSearchFilter({})).toMatch(/no structured filters/);
  });
});
