import { describe, it, expect } from "vitest";
import { withCircuitBreaker } from "./circuit";
import { LLMError, classifyHttpError, errorKindOf } from "./errors";
import type { LLMProvider, LLMTurn, RunTurnInput } from "./types";

const input: RunTurnInput = { system: "s", messages: [{ role: "user", content: "hi" }], tools: [] };
const ok: LLMTurn = { text: "ok", toolCalls: [], stop: "end" };

describe("circuit breaker: half-open", () => {
  it("lets exactly ONE request probe when the cooldown ends; the rest still fail fast", async () => {
    let t = 0;
    let calls = 0;
    let release!: () => void;
    let mode: "quota" | "slow-ok" = "quota";
    const inner: LLMProvider = {
      name: "mock",
      async runTurn() {
        calls++;
        if (mode === "quota") throw new LLMError("quota_exhausted", "no credits", 429);
        await new Promise<void>((r) => (release = r));
        return ok;
      },
    };
    const b = withCircuitBreaker(inner, { hardCooldownMs: 1_000, now: () => t });
    await expect(b.runTurn(input)).rejects.toMatchObject({ kind: "quota_exhausted" });

    t = 1_001; // cooldown over; credits were topped up
    mode = "slow-ok";
    const probe = b.runTurn(input);
    await Promise.resolve();
    // a second user arrives while the probe is in flight: not released onto the provider
    await expect(b.runTurn(input)).rejects.toThrow(/probe/);
    expect(b.circuit()).toMatchObject({ open: true, probing: true });
    release();
    await expect(probe).resolves.toEqual(ok);
    expect(calls).toBe(2);
    expect(b.circuit().open).toBe(false); // the probe succeeded: closed for everyone
  });

  it("re-opens when the probe fails", async () => {
    let t = 0;
    const inner: LLMProvider = {
      name: "mock",
      async runTurn() {
        throw new LLMError("unavailable", "502", 502);
      },
    };
    const b = withCircuitBreaker(inner, { failureThreshold: 1, softCooldownMs: 1_000, now: () => t });
    await expect(b.runTurn(input)).rejects.toThrow();
    t = 1_001;
    await expect(b.runTurn(input)).rejects.toThrow("502"); // the probe reached the provider
    expect(b.circuit()).toMatchObject({ open: true });
  });
});

describe("error classification precision", () => {
  it("treats a Gemini per-minute RESOURCE_EXHAUSTED as a rate limit, not an empty account", () => {
    const gemini =
      '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"You exceeded your current quota. Quota exceeded for metric: generate_content_free_tier_requests, limit: 15, quota_id: GenerateRequestsPerMinutePerProjectPerModel. Please retry in 21s."}}';
    expect(classifyHttpError(429, gemini)).toBe("rate_limited");
    expect(errorKindOf(new Error(gemini))).toBe("rate_limited");
  });

  it("treats a spent DAILY quota as exhausted even when it says 'retry in'", () => {
    const daily =
      '{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"You exceeded your current quota. Quota exceeded for metric: generate_content_free_tier_requests, limit: 50, quota_id: GenerateRequestsPerDayPerProjectPerModel. Please retry in 21s."}}';
    expect(classifyHttpError(429, daily)).toBe("quota_exhausted");
    expect(errorKindOf(new Error(daily))).toBe("quota_exhausted");
  });

  it("still recognises a real out-of-credits error", () => {
    const openai = '{"error":{"message":"You exceeded your current quota, please check your plan and billing details.","type":"insufficient_quota","code":"insufficient_quota"}}';
    expect(classifyHttpError(429, openai)).toBe("quota_exhausted");
  });

  it("doesn't read 'generate' as a rate limit, or a stray 'billing' as no credits", () => {
    expect(errorKindOf(new Error("failed to generate a response"))).toBe("unavailable");
    expect(classifyHttpError(400, '{"error":{"message":"Invalid value for billing_address field"}}')).toBe("bad_request");
  });
});
