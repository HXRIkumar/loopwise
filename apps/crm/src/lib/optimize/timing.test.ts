import { describe, it, expect } from "vitest";
import { bestSendWindow, daypartOf, TIMING_HIGH_MIN, TIMING_LOW_MIN } from "./timing";

const at = (isoUtc: string) => ({ occurredAt: new Date(isoUtc) });
const many = (n: number, isoUtc: string) => Array.from({ length: n }, () => at(isoUtc));

describe("daypartOf", () => {
  it("maps hours to dayparts at the documented boundaries", () => {
    expect(daypartOf(5)).toBe("morning");
    expect(daypartOf(11)).toBe("morning");
    expect(daypartOf(12)).toBe("afternoon");
    expect(daypartOf(16)).toBe("afternoon");
    expect(daypartOf(17)).toBe("evening");
    expect(daypartOf(21)).toBe("evening");
    expect(daypartOf(22)).toBe("night");
    expect(daypartOf(4)).toBe("night");
  });
});

describe("bestSendWindow", () => {
  it("says it's too sparse below the low threshold (never invents a window)", () => {
    const w = bestSendWindow(many(TIMING_LOW_MIN - 1, "2026-06-01T13:00:00Z"));
    expect(w.confidence).toBe("none");
    expect(w.label).toBe("");
    expect(w.reason).toMatch(/too few|No engagement/i);
  });

  it("derives 'weekday evenings' from a real evening-on-weekdays cluster (IST)", () => {
    // 13:00 UTC + 5:30 = 18:30 IST on Mon 2026-06-01 → weekday evening
    const w = bestSendWindow(many(TIMING_HIGH_MIN + 10, "2026-06-01T13:00:00Z"));
    expect(w.daypart).toBe("evening");
    expect(w.dayType).toBe("weekday");
    expect(w.label).toBe("weekday evenings");
    expect(w.confidence).toBe("high");
    expect(w.reason).toMatch(/evenings/);
  });

  it("detects a weekend bias on a per-day basis", () => {
    // 20 on Sat 13:30 IST + 2 on a weekday → weekendAvg(10) > weekdayAvg(0.4)
    const w = bestSendWindow([
      ...many(20, "2026-06-06T08:00:00Z"), // Sat afternoon IST
      ...many(2, "2026-06-03T08:00:00Z"), // Wed
    ]);
    expect(w.dayType).toBe("weekend");
    expect(w.daypart).toBe("afternoon");
    expect(w.label).toBe("weekend afternoons");
  });

  it("applies the IST shift across midnight", () => {
    // 20:00 UTC + 5:30 = 01:30 next day IST → night
    const w = bestSendWindow(many(10, "2026-06-01T20:00:00Z"));
    expect(w.daypart).toBe("night");
    expect(w.confidence).toBe("low"); // 10 is ≥ LOW_MIN but < HIGH_MIN
  });

  it("reports low confidence between the thresholds", () => {
    const w = bestSendWindow(many(TIMING_LOW_MIN, "2026-06-01T13:00:00Z"));
    expect(w.confidence).toBe("low");
    expect(w.sampleSize).toBe(TIMING_LOW_MIN);
  });
});
