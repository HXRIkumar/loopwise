import { describe, it, expect } from "vitest";
import {
  scoreCustomer,
  trendSignal,
  CHURN_HIGH,
  CHURN_MEDIUM,
  type ScoreInput,
} from "./score";

const NOW = new Date("2026-06-14T00:00:00.000Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

// A reasonable baseline: brand-loyal, frequent, recently active, decent LTV.
function customer(overrides: Partial<ScoreInput> = {}): ScoreInput {
  return {
    persona: "BRAND_LOYAL",
    ltv: 40_000,
    totalOrders: 8,
    lastOrderDate: daysAgo(20),
    createdAt: daysAgo(730), // 2 years tenure
    ...overrides,
  };
}

describe("scoreCustomer — churn risk", () => {
  it("flags a dormant, long-overdue, one-order customer as high churn risk", () => {
    const s = scoreCustomer(
      customer({ persona: "DORMANT", totalOrders: 1, ltv: 4_000, lastOrderDate: daysAgo(300) }),
      {},
      NOW
    );
    expect(s.churnBand).toBe("high");
    expect(s.churnRisk).toBeGreaterThanOrEqual(CHURN_HIGH);
  });

  it("scores an active, frequent, brand-loyal customer as low churn risk", () => {
    const s = scoreCustomer(customer({ lastOrderDate: daysAgo(10), totalOrders: 12 }), {}, NOW);
    expect(s.churnBand).toBe("low");
    expect(s.churnRisk).toBeLessThan(CHURN_MEDIUM);
  });

  it("treats a registered-but-never-ordered customer as elevated risk", () => {
    const s = scoreCustomer(
      customer({ persona: "NEW", totalOrders: 0, ltv: 0, lastOrderDate: null }),
      {},
      NOW
    );
    expect(s.signals.daysSinceOrder).toBeNull();
    expect(s.reasons[0]).toMatch(/no orders on record/i);
    expect(s.churnRisk).toBeGreaterThan(CHURN_MEDIUM);
  });

  it("keeps every score within [0,1]", () => {
    for (const persona of ["DORMANT", "NEW", "HIGH_SPENDER", "BRAND_LOYAL", "DISCOUNT_HUNTER"] as const) {
      const s = scoreCustomer(customer({ persona }), {}, NOW);
      expect(s.churnRisk).toBeGreaterThanOrEqual(0);
      expect(s.churnRisk).toBeLessThanOrEqual(1);
      expect(s.purchaseLikelihood).toBeGreaterThanOrEqual(0);
      expect(s.purchaseLikelihood).toBeLessThanOrEqual(1);
    }
  });
});

describe("scoreCustomer — purchase likelihood", () => {
  it("gives an active, frequent buyer high purchase likelihood", () => {
    const s = scoreCustomer(customer({ lastOrderDate: daysAgo(15), totalOrders: 14 }), {}, NOW);
    expect(s.purchaseLikelihood).toBeGreaterThan(0.6);
  });

  it("gives a long-dormant customer low purchase likelihood", () => {
    const s = scoreCustomer(
      customer({ persona: "DORMANT", lastOrderDate: daysAgo(400), totalOrders: 1 }),
      {},
      NOW
    );
    expect(s.purchaseLikelihood).toBeLessThan(0.4);
  });
});

describe("scoreCustomer — reasons cite real numbers", () => {
  it("explains overdue recency with the day count and cadence", () => {
    const s = scoreCustomer(
      customer({ totalOrders: 4, lastOrderDate: daysAgo(365), createdAt: daysAgo(730) }),
      {},
      NOW
    );
    // cadence ≈ 730/4 ≈ 182d; 365d ago ≈ 2× overdue
    expect(s.reasons.join(" ")).toMatch(/365d ago/);
    expect(s.reasons.join(" ")).toMatch(/overdue/);
  });

  it("uses the cohort average for monetary when provided, else falls back", () => {
    const withCohort = scoreCustomer(customer({ ltv: 60_000 }), { cohortAvgLtv: 30_000 }, NOW);
    expect(withCohort.signals.ltvVsCohort).toBe(2);
    expect(withCohort.reasons.join(" ")).toMatch(/cohort average/);

    const without = scoreCustomer(customer({ ltv: 60_000 }), {}, NOW);
    expect(without.signals.ltvVsCohort).toBeNull();
    expect(without.reasons.join(" ")).toMatch(/lifetime value/);
  });
});

describe("trendSignal", () => {
  it("returns slowing=false with fewer than 3 orders", () => {
    expect(trendSignal([daysAgo(10), daysAgo(40)], NOW).slowing).toBe(false);
  });

  it("detects a slowing buyer (latest gap >> typical gap)", () => {
    // regular ~30d gaps, then a long silence
    const dates = [daysAgo(400), daysAgo(370), daysAgo(340), daysAgo(310), daysAgo(120)];
    const t = trendSignal(dates, NOW);
    expect(t.slowing).toBe(true);
    expect(t.lastGapDays).toBeGreaterThan((t.typicalGapDays ?? 0) * 1.5);
  });

  it("does not flag a steady buyer as slowing", () => {
    const dates = [daysAgo(90), daysAgo(60), daysAgo(30), daysAgo(5)];
    expect(trendSignal(dates, NOW).slowing).toBe(false);
  });

  it("folds a slowing trend into a higher churn risk when order dates are supplied", () => {
    const base = customer({ totalOrders: 5, lastOrderDate: daysAgo(120), createdAt: daysAgo(420) });
    const slowingDates = [daysAgo(400), daysAgo(370), daysAgo(340), daysAgo(310), daysAgo(120)];
    const withTrend = scoreCustomer({ ...base, orderDates: slowingDates }, {}, NOW);
    const withoutTrend = scoreCustomer(base, {}, NOW);
    expect(withTrend.signals.slowing).toBe(true);
    expect(withTrend.churnRisk).toBeGreaterThan(withoutTrend.churnRisk);
  });
});

describe("scoreCustomer — band thresholds", () => {
  it("maps churnRisk onto bands at the documented cutoffs", () => {
    const high = scoreCustomer(
      customer({ persona: "DORMANT", totalOrders: 1, ltv: 2_000, lastOrderDate: daysAgo(500) }),
      {},
      NOW
    );
    expect(high.churnBand).toBe("high");

    const low = scoreCustomer(
      customer({ persona: "BRAND_LOYAL", totalOrders: 20, ltv: 90_000, lastOrderDate: daysAgo(5) }),
      {},
      NOW
    );
    expect(low.churnBand).toBe("low");
  });
});
