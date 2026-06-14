import { describe, it, expect } from "vitest";
import { parseCustomerRow, validateRows } from "./import";

describe("parseCustomerRow", () => {
  it("accepts a complete row and lowercases the email", () => {
    const r = parseCustomerRow({
      name: "Asha Rao",
      email: "Asha.Rao@Example.com",
      phone: "9876543210",
      persona: "HIGH_SPENDER",
      branch: "Kolkata",
      ltv: "52000",
      totalOrders: "7",
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.email).toBe("asha.rao@example.com");
      expect(r.data.ltv).toBe(52000); // coerced from string
      expect(r.data.persona).toBe("HIGH_SPENDER");
      expect(r.data.branch).toBe("Kolkata");
    }
  });

  it("defaults persona to NEW when blank and leaves branch undefined", () => {
    const r = parseCustomerRow({ name: "X", email: "x@y.com", phone: "12345" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.persona).toBe("NEW");
      expect(r.data.branch).toBeUndefined();
    }
  });

  it("normalizes case/spacing for persona and branch", () => {
    const r = parseCustomerRow({ name: "X", email: "x@y.com", phone: "12345", persona: "discount hunter", branch: "mumbai" });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.data.persona).toBe("DISCOUNT_HUNTER");
      expect(r.data.branch).toBe("Mumbai");
    }
  });

  it("rejects an invalid email", () => {
    const r = parseCustomerRow({ name: "X", email: "not-an-email", phone: "12345" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/email/i);
  });

  it("rejects a missing name", () => {
    expect(parseCustomerRow({ name: "", email: "x@y.com", phone: "12345" }).ok).toBe(false);
  });

  it("rejects an unknown branch / persona", () => {
    expect(parseCustomerRow({ name: "X", email: "x@y.com", phone: "12345", branch: "Chennai" }).ok).toBe(false);
    expect(parseCustomerRow({ name: "X", email: "x@y.com", phone: "12345", persona: "WHALE" }).ok).toBe(false);
  });
});

describe("validateRows", () => {
  it("splits valid rows from per-row errors and dedupes within the file", () => {
    const { valid, errors } = validateRows([
      { name: "A", email: "a@x.com", phone: "111", persona: "NEW" },
      { name: "B", email: "bad", phone: "222" }, // invalid email
      { name: "C", email: "A@x.com", phone: "333" }, // dup of row 1 (case-insensitive)
      { name: "D", email: "d@x.com", phone: "444", branch: "Delhi" },
    ]);
    expect(valid.map((v) => v.email)).toEqual(["a@x.com", "d@x.com"]);
    expect(errors).toHaveLength(2);
    expect(errors[0].row).toBe(2);
    expect(errors[1].row).toBe(3);
    expect(errors[1].message).toMatch(/duplicate/i);
  });

  it("never throws on empty / junk input", () => {
    expect(() => validateRows([])).not.toThrow();
    expect(validateRows([{}]).errors).toHaveLength(1);
  });
});
