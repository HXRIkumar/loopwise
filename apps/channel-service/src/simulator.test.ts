import { describe, it, expect } from "vitest";
import { createHash } from "crypto";
import { buildTimeline, providerEventId } from "./simulator";
import { CHANNEL_PROFILES, CHANNELS, type Channel } from "./config";

const N = 4000;

function rates(channel: Channel) {
  let delivered = 0;
  let converted = 0;
  let final = 0;
  let monotonicOk = 0;
  for (let i = 0; i < N; i++) {
    const t = buildTimeline(`c${i}`, channel);
    if (t.some((e) => e.type === "DELIVERED")) delivered++;
    if (t.some((e) => e.type === "CONVERTED")) converted++;
    if (t.filter((e) => e.final).length === 1) final++;
    // occurredAt must be strictly increasing (true chronological order)
    const times = t.map((e) => new Date(e.occurredAt).getTime());
    if (times.every((v, idx) => idx === 0 || v > times[idx - 1])) monotonicOk++;
  }
  return { delivered: delivered / N, converted: converted / N, final, monotonicOk };
}

describe("buildTimeline — channel-aware simulator", () => {
  it("always starts with exactly one final event and monotonic occurredAt", () => {
    for (const ch of CHANNELS) {
      const r = rates(ch);
      expect(r.final).toBe(N); // exactly one final per timeline
      expect(r.monotonicOk).toBe(N);
    }
  });

  it("delivered-rate tracks each channel's configured probability (±4%)", () => {
    for (const ch of CHANNELS) {
      const r = rates(ch);
      expect(Math.abs(r.delivered - CHANNEL_PROFILES[ch].delivered)).toBeLessThan(0.04);
    }
  });

  it("channels genuinely differ — WhatsApp converts more than SMS", () => {
    const wa = rates("WHATSAPP").converted;
    const sms = rates("SMS").converted;
    // WhatsApp's funnel (0.92*0.8*0.7*0.3*0.12) >> SMS (0.97*0.55*0.6*0.12*0.10)
    expect(wa).toBeGreaterThan(sms);
  });

  it("every timeline opens with SENT (the per-communication claim in pg-queue relies on it)", () => {
    for (let i = 0; i < 500; i++) expect(buildTimeline(`c${i}`, CHANNELS[i % 4])[0].type).toBe("SENT");
  });
});

describe("providerEventId — deterministic per (communicationId, stage)", () => {
  it("is a uuid-shaped sha256 of '<communicationId>:<stage>', identical across runs", () => {
    const h = createHash("sha256").update("comm-1:SENT").digest("hex");
    expect(providerEventId("comm-1", "SENT")).toBe(`${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`);
    expect(providerEventId("comm-1", "SENT")).toBe(providerEventId("comm-1", "SENT"));
    expect(providerEventId("comm-1", "SENT")).not.toBe(providerEventId("comm-1", "DELIVERED"));
    expect(providerEventId("comm-1", "SENT")).not.toBe(providerEventId("comm-2", "SENT"));
  });

  it("two timelines for the same communication share ids for every stage they both reach", () => {
    for (let i = 0; i < 200; i++) {
      const a = new Map(buildTimeline("comm-x", "WHATSAPP").map((e) => [e.type, e.providerEventId]));
      const b = buildTimeline("comm-x", "WHATSAPP");
      for (const e of b) {
        expect(e.providerEventId).toBe(providerEventId("comm-x", e.type));
        if (a.has(e.type)) expect(a.get(e.type)).toBe(e.providerEventId);
      }
    }
  });
});
