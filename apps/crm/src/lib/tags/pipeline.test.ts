import { describe, it, expect } from "vitest";
import { deriveTags, mergeTags, prominentTags, VIP_LTV, MID_LTV, type TaggableCustomer } from "./pipeline";
import type { Persona } from "@prisma/client";

const NOW = new Date("2026-06-14T00:00:00.000Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

const cust = (over: Partial<TaggableCustomer>): TaggableCustomer => ({
  persona: "NEW" as Persona,
  ltv: 0,
  totalOrders: 0,
  lastOrderDate: null,
  ...over,
});

describe("deriveTags", () => {
  it("maps every persona to its slug", () => {
    const map: Record<Persona, string> = {
      HIGH_SPENDER: "high-spender",
      DORMANT: "dormant",
      NEW: "new",
      DISCOUNT_HUNTER: "discount-hunter",
      BRAND_LOYAL: "brand-loyal",
    };
    for (const [persona, slug] of Object.entries(map)) {
      expect(deriveTags(cust({ persona: persona as Persona }), NOW)).toContain(slug);
    }
  });

  it("recency bands from last order date", () => {
    expect(deriveTags(cust({ lastOrderDate: daysAgo(10) }), NOW)).toContain("active-30d");
    expect(deriveTags(cust({ lastOrderDate: daysAgo(60) }), NOW)).toContain("lapsed-90d");
    expect(deriveTags(cust({ lastOrderDate: daysAgo(200) }), NOW)).toContain("dormant-180d");
    // exact boundaries: 30 → active, 90 → lapsed
    expect(deriveTags(cust({ lastOrderDate: daysAgo(30) }), NOW)).toContain("active-30d");
    expect(deriveTags(cust({ lastOrderDate: daysAgo(90) }), NOW)).toContain("lapsed-90d");
  });

  it("no recency tag when the customer never ordered", () => {
    const tags = deriveTags(cust({ lastOrderDate: null }), NOW);
    expect(tags.some((t) => t.includes("30d") || t.includes("90d") || t.includes("180d"))).toBe(false);
  });

  it("value bands by LTV thresholds", () => {
    expect(deriveTags(cust({ ltv: VIP_LTV }), NOW)).toContain("vip");
    expect(deriveTags(cust({ ltv: VIP_LTV - 1 }), NOW)).toContain("mid-value");
    expect(deriveTags(cust({ ltv: MID_LTV }), NOW)).toContain("mid-value");
    expect(deriveTags(cust({ ltv: MID_LTV - 1 }), NOW)).toContain("low-value");
  });

  it("behavior: repeat-buyer vs one-order vs none", () => {
    expect(deriveTags(cust({ totalOrders: 5 }), NOW)).toContain("repeat-buyer");
    expect(deriveTags(cust({ totalOrders: 1 }), NOW)).toContain("one-order");
    const zero = deriveTags(cust({ totalOrders: 0 }), NOW);
    expect(zero).not.toContain("repeat-buyer");
    expect(zero).not.toContain("one-order");
  });

  it("a realistic VIP dormant high-spender", () => {
    const tags = deriveTags(
      cust({ persona: "HIGH_SPENDER" as Persona, ltv: 90000, totalOrders: 6, lastOrderDate: daysAgo(200) }),
      NOW
    );
    expect(tags).toEqual(expect.arrayContaining(["high-spender", "dormant-180d", "vip", "repeat-buyer"]));
  });
});

describe("mergeTags", () => {
  it("keeps manual tags (non-derived) and de-dupes against derived", () => {
    const merged = mergeTags(["vip", "dormant-180d"], ["vip", "loyal-vip-2025", "win-back-may"]);
    expect(merged).toEqual(["vip", "dormant-180d", "loyal-vip-2025", "win-back-may"]); // 'vip' not duplicated
  });
  it("drops persisted copies of derived slugs (they're recomputed)", () => {
    expect(mergeTags(["new"], ["new", "active-30d"])).toEqual(["new"]); // both persisted are derived slugs
  });
});

describe("prominentTags", () => {
  it("orders persona → value → recency → behavior, so the top few are the meaningful ones", () => {
    // deriveTags emits [persona, recency, value, behavior]; prominence reorders to persona/value/recency first
    const derived = deriveTags(
      cust({ persona: "HIGH_SPENDER" as Persona, ltv: 90000, totalOrders: 6, lastOrderDate: daysAgo(200) }),
      NOW
    );
    const top3 = prominentTags(derived).slice(0, 3);
    expect(top3).toEqual(["high-spender", "vip", "dormant-180d"]);
  });

  it("keeps manual tags last and preserves input order within a group", () => {
    const ordered = prominentTags(["repeat-buyer", "win-back", "vip", "new"]);
    expect(ordered[0]).toBe("new"); // persona
    expect(ordered[1]).toBe("vip"); // value
    expect(ordered[ordered.length - 1]).toBe("win-back"); // manual → last
  });

  it("is a stable reorder (same length, same members)", () => {
    const input = ["low-value", "active-30d", "brand-loyal", "repeat-buyer"];
    expect([...prominentTags(input)].sort()).toEqual([...input].sort());
  });
});
