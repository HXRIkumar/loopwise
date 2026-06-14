import { describe, it, expect } from "vitest";
import { evaluateTriggers, MIN_TRIGGER_COUNT, type TriggerSignal } from "./rules";

const sig = (over: Partial<TriggerSignal> = {}): TriggerSignal => ({
  count: 10,
  value: 500_000,
  channelLabel: "WhatsApp",
  channelReason: "best converting for high-spenders",
  ...over,
});

describe("evaluateTriggers", () => {
  it("emits a suggestion per rule with a real cohort, grounded in count + value", () => {
    const out = evaluateTriggers({ "vip-churn-winback": sig({ count: 12, value: 800_000 }) });
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("vip-churn-winback");
    expect(out[0].rationale).toMatch(/12 VIP/);
    expect(out[0].rationale).toMatch(/₹8,00,000/);
    // the prefilled prompt lands in the agent flow and carries the recommended channel
    expect(out[0].suggestedPrompt).toMatch(/Propose a win-back campaign/);
    expect(out[0].suggestedPrompt).toMatch(/WhatsApp/);
    expect(out[0].suggestedPrompt).toMatch(/Show your reasoning/);
  });

  it("drops rules below MIN_TRIGGER_COUNT (not worth a campaign)", () => {
    const out = evaluateTriggers({
      "vip-churn-winback": sig({ count: MIN_TRIGGER_COUNT - 1 }),
      "loyal-highintent-reward": sig({ count: MIN_TRIGGER_COUNT }),
    });
    expect(out.map((t) => t.id)).toEqual(["loyal-highintent-reward"]);
  });

  it("sorts suggestions by ₹ at stake, highest first", () => {
    const out = evaluateTriggers({
      "new-highintent-second-purchase": sig({ count: 30, value: 100_000 }),
      "vip-churn-winback": sig({ count: 8, value: 900_000 }),
      "highvalue-lapsing-reengage": sig({ count: 15, value: 400_000 }),
    });
    expect(out.map((t) => t.id)).toEqual([
      "vip-churn-winback",
      "highvalue-lapsing-reengage",
      "new-highintent-second-purchase",
    ]);
  });

  it("omits the channel clause when there's no recommendation (cold start)", () => {
    const out = evaluateTriggers({
      "vip-churn-winback": sig({ channelLabel: null, channelReason: null }),
    });
    expect(out[0].channelLabel).toBeNull();
    expect(out[0].suggestedPrompt).not.toMatch(/Recommended channel/);
  });

  it("returns nothing when no rule clears the threshold", () => {
    expect(evaluateTriggers({})).toEqual([]);
    expect(evaluateTriggers({ "loyal-highintent-reward": sig({ count: 0 }) })).toEqual([]);
  });
});
