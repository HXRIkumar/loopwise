/**
 * Send-time optimization — PURE (no DB), unit-testable. From WHEN customers actually engaged
 * (real CommunicationEvent timestamps for OPENED/READ/CLICKED/CONVERTED, supplied by the loader),
 * it derives a recommended send window ("weekday evenings"). If the data is too thin it says so
 * (low / no confidence) rather than inventing a window — grounded and defensible.
 *
 * Times are interpreted in the business timezone (IST by default) so "evening" means evening for
 * StyleArc's shoppers, not UTC. The loader passes raw timestamps; this module does the TZ shift.
 */
export type Daypart = "morning" | "afternoon" | "evening" | "night";

const DAYPARTS: Daypart[] = ["morning", "afternoon", "evening", "night"];
const DAYPART_LABEL: Record<Daypart, string> = {
  morning: "mornings",
  afternoon: "afternoons",
  evening: "evenings",
  night: "late nights",
};

/** India Standard Time, the StyleArc business timezone. */
export const IST_OFFSET_MINUTES = 330;
/** ≥ this many engagement events → high confidence; ≥ LOW → low; below → none (say it's too sparse). */
export const TIMING_HIGH_MIN = 30;
export const TIMING_LOW_MIN = 8;

export function daypartOf(hour: number): Daypart {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 22) return "evening";
  return "night";
}

export type SendWindow = {
  label: string; // "weekday evenings" | "evenings" | "" when no confidence
  daypart: Daypart | null;
  dayType: "weekday" | "weekend" | "any";
  confidence: "high" | "low" | "none";
  sampleSize: number;
  reason: string; // grounded, human-readable
  distribution: { daypart: Daypart; count: number }[];
};

export function bestSendWindow(
  events: { occurredAt: Date | string }[],
  opts?: { tzOffsetMinutes?: number }
): SendWindow {
  const offset = opts?.tzOffsetMinutes ?? IST_OFFSET_MINUTES;
  const sampleSize = events.length;

  const byDaypart = new Map<Daypart, number>(DAYPARTS.map((d) => [d, 0]));
  let weekdayCount = 0;
  let weekendCount = 0;

  for (const e of events) {
    const t = (typeof e.occurredAt === "string" ? new Date(e.occurredAt) : e.occurredAt).getTime();
    if (!Number.isFinite(t)) continue;
    // Shift into local time, then read components in UTC (so they reflect the shifted clock).
    const local = new Date(t + offset * 60_000);
    const hour = local.getUTCHours();
    const dow = local.getUTCDay(); // 0 = Sunday … 6 = Saturday
    const dp = daypartOf(hour);
    byDaypart.set(dp, (byDaypart.get(dp) ?? 0) + 1);
    if (dow === 0 || dow === 6) weekendCount++;
    else weekdayCount++;
  }

  const distribution = DAYPARTS.map((daypart) => ({ daypart, count: byDaypart.get(daypart) ?? 0 }));

  if (sampleSize < TIMING_LOW_MIN) {
    return {
      label: "",
      daypart: null,
      dayType: "any",
      confidence: "none",
      sampleSize,
      reason:
        sampleSize === 0
          ? "No engagement data yet — Loop will recommend a send time once campaigns have run."
          : `Only ${sampleSize} engagement events so far — too few to recommend a send time confidently.`,
      distribution,
    };
  }

  const topDaypart = distribution.reduce((a, b) => (b.count > a.count ? b : a)).daypart;

  // Fair weekday/weekend comparison on a per-day basis (5 weekdays vs 2 weekend days).
  const weekdayAvg = weekdayCount / 5;
  const weekendAvg = weekendCount / 2;
  let dayType: SendWindow["dayType"] = "any";
  if (weekendAvg > weekdayAvg * 1.2) dayType = "weekend";
  else if (weekdayAvg > weekendAvg * 1.2) dayType = "weekday";

  const label = `${dayType === "any" ? "" : dayType + " "}${DAYPART_LABEL[topDaypart]}`.trim();
  const topCount = byDaypart.get(topDaypart) ?? 0;
  const confidence = sampleSize >= TIMING_HIGH_MIN ? "high" : "low";

  return {
    label,
    daypart: topDaypart,
    dayType,
    confidence,
    sampleSize,
    reason:
      `Most opens & clicks land on ${label} (${topCount} of ${sampleSize} engagement events).` +
      (confidence === "low" ? " Limited data — treat as an early signal." : ""),
    distribution,
  };
}
