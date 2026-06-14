import { describe, it, expect } from "vitest";
import { suggestActions, resolveActions, extractSearchQuery } from "./actions";

describe("suggestActions", () => {
  it("offers Add customer for an add-a-customer request", () => {
    expect(suggestActions("can you add a new customer?")).toContain("add-customer");
  });

  it("offers propose-campaign for a propose/suggest-a-campaign request", () => {
    expect(suggestActions("propose a win-back campaign for dormant VIPs")).toContain("propose-campaign");
  });

  it("offers the campaign builder for build/make-a-campaign (not propose)", () => {
    const a = suggestActions("make a new campaign");
    expect(a).toContain("open-campaign-builder");
    expect(a).not.toContain("propose-campaign");
  });

  it("offers Search customers for find/show customer requests", () => {
    expect(suggestActions("find VIP customers at churn risk")).toContain("search-customers");
    expect(suggestActions("show me dormant high spenders")).toContain("search-customers");
  });

  it("returns nothing for a plain question (no action implied)", () => {
    expect(suggestActions("what is on this page?")).toEqual([]);
    expect(suggestActions("how does attribution work?")).toEqual([]);
  });

  it("caps at two actions", () => {
    expect(suggestActions("add a customer and propose a campaign and find customers").length).toBeLessThanOrEqual(2);
  });
});

describe("resolveActions", () => {
  it("builds safe deep-link hrefs (navigations / form-opens only)", () => {
    const r = resolveActions(["add-customer", "search-customers"], "find dormant customers");
    expect(r[0]).toMatchObject({ id: "add-customer", href: "/customers?add=1" });
    expect(r[1].href).toBe("/customers?search=dormant%20customers");
  });

  it("propose-campaign deep-links into the agent prefilled", () => {
    const [a] = resolveActions(["propose-campaign"], "propose a loyalty campaign");
    expect(a.href).toMatch(/^\/loop\?prompt=/);
    expect(decodeURIComponent(a.href)).toContain("loyalty campaign");
  });
});

describe("extractSearchQuery", () => {
  it("strips the leading find/search/show verbiage", () => {
    expect(extractSearchQuery("find VIP customers at churn risk")).toBe("VIP customers at churn risk");
    expect(extractSearchQuery("show me dormant buyers?")).toBe("dormant buyers");
    expect(extractSearchQuery("VIP customers")).toBe("VIP customers");
  });
});
