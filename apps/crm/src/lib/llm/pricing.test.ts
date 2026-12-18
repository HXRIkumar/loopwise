import { describe, it, expect } from "vitest";
import { costUsd, priceFor } from "./pricing";

describe("pricing", () => {
  it("resolves dated snapshots to their family, longest prefix first", () => {
    expect(priceFor("gpt-4.1-mini-2025-04-14")).toEqual(priceFor("gpt-4.1-mini"));
    expect(priceFor("gpt-4.1-2025-04-14")).toEqual(priceFor("gpt-4.1"));
    expect(priceFor("gpt-4.1-mini")).not.toEqual(priceFor("gpt-4.1"));
  });

  it("returns null for unknown models instead of guessing", () => {
    expect(priceFor("some-new-model")).toBeNull();
    expect(costUsd("some-new-model", { inputTokens: 1000, outputTokens: 1000 })).toBeNull();
    expect(costUsd("gpt-4.1-mini", undefined)).toBeNull();
  });

  it("bills cached input at the cached rate", () => {
    // gpt-4.1-mini: $0.40 in, $0.10 cached in, $1.60 out per 1M
    const cost = costUsd("gpt-4.1-mini", { inputTokens: 1_000_000, cachedInputTokens: 500_000, outputTokens: 100_000 });
    expect(cost).toBeCloseTo(0.5 * 0.4 + 0.5 * 0.1 + 0.1 * 1.6, 10);
  });

  it("never counts more cached tokens than input tokens", () => {
    const cost = costUsd("gpt-4.1-mini", { inputTokens: 100, cachedInputTokens: 500, outputTokens: 0 });
    expect(cost).toBeCloseTo((100 * 0.1) / 1_000_000, 12);
  });
});
