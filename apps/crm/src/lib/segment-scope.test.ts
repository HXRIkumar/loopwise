import { describe, it, expect } from "vitest";
import { applyOwnerScope, buildCustomerWhere, SegmentFilterSchema } from "./segment";

describe("owner scope on segment filters", () => {
  it("pins an employee's filter to their own id, discarding any supplied ownerId", () => {
    expect(applyOwnerScope({ personas: ["DORMANT"], ownerId: "someone-else" }, "me")).toEqual({
      personas: ["DORMANT"],
      ownerId: "me",
    });
  });

  it("removes any supplied ownerId for admins / unrestricted callers", () => {
    expect(applyOwnerScope({ minLtv: 1000, ownerId: "someone-else" }, null)).toEqual({ minLtv: 1000 });
  });

  it("becomes a where-clause on Customer.ownerId", () => {
    expect(buildCustomerWhere({ personas: ["NEW"], ownerId: "me" })).toMatchObject({ persona: { in: ["NEW"] }, ownerId: "me" });
    expect(buildCustomerWhere({ personas: ["NEW"] })).not.toHaveProperty("ownerId");
  });

  it("still rejects unknown filter keys (strict schema)", () => {
    expect(SegmentFilterSchema.safeParse({ city: "Chennai" }).success).toBe(false);
  });
});
