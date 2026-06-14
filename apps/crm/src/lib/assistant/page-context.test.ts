import { describe, it, expect } from "vitest";
import { pageKeyFromPath } from "./page-context";

describe("pageKeyFromPath", () => {
  it("maps the known routes", () => {
    expect(pageKeyFromPath("/")).toBe("dashboard");
    expect(pageKeyFromPath("/customers")).toBe("customers");
    expect(pageKeyFromPath("/customers/abc123")).toBe("customer-detail");
    expect(pageKeyFromPath("/analytics")).toBe("analytics");
    expect(pageKeyFromPath("/campaigns")).toBe("campaigns");
    expect(pageKeyFromPath("/campaigns/new")).toBe("campaign-new");
    expect(pageKeyFromPath("/campaigns/ckxyz")).toBe("campaign-detail");
    expect(pageKeyFromPath("/studio")).toBe("studio");
    expect(pageKeyFromPath("/loop")).toBe("loop");
    expect(pageKeyFromPath("/opportunities")).toBe("opportunities");
  });

  it("distinguishes /campaigns/new from a campaign detail id", () => {
    expect(pageKeyFromPath("/campaigns/new")).toBe("campaign-new");
    expect(pageKeyFromPath("/campaigns/xyz")).not.toBe("campaign-new");
  });

  it("normalizes trailing slashes and unknown routes", () => {
    expect(pageKeyFromPath("/customers/")).toBe("customers");
    expect(pageKeyFromPath("/about")).toBe("general");
    expect(pageKeyFromPath("")).toBe("dashboard");
  });
});
