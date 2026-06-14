import { describe, it, expect } from "vitest";
import { searchToSegmentFilter, suggestSegmentName, buildSegmentDescription } from "./from-search";

describe("searchToSegmentFilter", () => {
  it("maps persona / LTV / inactivity / exact order count and a branch", () => {
    const { segmentFilter } = searchToSegmentFilter(
      { personas: ["HIGH_SPENDER"], minLtv: 50_000, inactiveDays: 90, orderCountEq: 1 },
      "Kolkata"
    );
    expect(segmentFilter).toEqual({
      personas: ["HIGH_SPENDER"],
      minLtv: 50_000,
      minDaysSinceOrder: 90,
      minOrders: 1,
      maxOrders: 1,
      branch: "Kolkata",
    });
  });

  it("records tag/score constraints as unmapped (kept in the description, not the filter)", () => {
    const { segmentFilter, unmapped } = searchToSegmentFilter({
      tagsAny: ["vip"],
      churnBand: "high",
      minPurchaseLikelihood: 0.6,
    });
    expect(segmentFilter).toEqual({}); // nothing the SegmentFilter can express
    expect(unmapped).toEqual(["tags (any): vip", "churn risk: high", "purchase likelihood ≥ 60%"]);
  });

  it("omits branch when not scoped (admin)", () => {
    const { segmentFilter } = searchToSegmentFilter({ personas: ["NEW"] });
    expect(segmentFilter.branch).toBeUndefined();
  });
});

describe("suggestSegmentName", () => {
  it("cleans + caps the query into a name", () => {
    expect(suggestSegmentName("vip customers at churn risk")).toBe("Vip customers at churn risk");
    expect(suggestSegmentName("  dormant   buyers?  ")).toBe("Dormant buyers");
    expect(suggestSegmentName("x".repeat(80)).length).toBeLessThanOrEqual(60);
    expect(suggestSegmentName("")).toBe("Saved search");
  });
});

describe("buildSegmentDescription", () => {
  it("preserves the query + interpreted filter + unmapped note", () => {
    const d = buildSegmentDescription("VIP at churn risk", "tags=vip · churn=high", ["churn risk: high"]);
    expect(d).toMatch(/Saved from search/);
    expect(d).toMatch(/Interpreted as: tags=vip/);
    expect(d).toMatch(/not re-resolved/);
  });
});
