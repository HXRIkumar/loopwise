/**
 * Predictive scoring — PURE (no DB), so it's unit-testable and runs in-memory at read time (the same
 * pattern as lib/tags/pipeline.ts and lib/opportunities.ts). Two scores per customer, both computed
 * from REAL denormalized fields the customer list already loads — never invented, never an LLM guess:
 *
 *   churnRisk (0..1)          — how likely this customer is to lapse, RFM-style
 *   purchaseLikelihood (0..1) — how likely they are to buy again soon
 *
 * It's a TRANSPARENT weighted heuristic, not a trained model. Every score ships with `reasons[]` that
 * cite the actual numbers behind it ("No order in 142 days vs ~38-day cadence").
 *
 * NOTE: the predictive UI (dashboard widget, /customers columns, detail card) was removed in the
 * declutter pass; this module is retained because triggers, the admin rollup, NLP search ranking, and
 * the page-aware assistant still consume the scores internally. No predictive surface ships to users.
 *
 * ── The formula (documented so it's defensible) ───────────────────────────────────────────────────
 * Three RFM signals, each normalised to 0..1, plus a small persona nudge:
 *   recencyScore   1 = badly overdue. overdue = daysSinceOrder / personalCadence; mapped (0.5→0, 3→1).
 *                  Never ordered → 0.85 (registered but never engaged = high risk).
 *   freqScore      1 = frequent. ordersPerYear / TARGET_ORDERS_PER_YEAR, capped at 1.
 *   monScore       1 = valuable. LTV vs cohort average (2× avg → 1); falls back to LTV/VIP_LTV.
 *   personalCadence = tenureDays / max(1, totalOrders)  — their own average gap between orders.
 *
 *   churnRisk          = 0.55·recencyScore + 0.30·(1−freqScore) + 0.15·(1−monScore) + personaΔchurn
 *   purchaseLikelihood = 0.50·(1−recencyScore) + 0.35·freqScore + 0.15·monScore       + personaΔbuy
 * both clamped to [0,1]. churnBand: high ≥ 0.66 · medium ≥ 0.33 · low otherwise.
 *
 * Optional TREND enhancer: if recent order dates are supplied (detail page) and the latest gap is
 * ≥ TREND_SLOWING_RATIO× their typical gap, churnRisk gets a small bounded bump — "buying less often
 * lately". The list path omits it (no per-row order loads), so the base score is cadence-only there.
 */
import type { Customer, Persona } from "@prisma/client";
import { VIP_LTV } from "@/lib/tags/pipeline";

const DAY_MS = 86_400_000;

// ── Tunable, documented constants ──────────────────────────────────────────────────────────────
/** A "frequent" StyleArc shopper buys ~every 2 months; 6 orders/yr saturates the frequency signal. */
export const TARGET_ORDERS_PER_YEAR = 6;
/** Floor on personal cadence so hyper-active buyers don't get a divide-by-tiny recency blow-up. */
export const MIN_CADENCE_DAYS = 14;
/** Expected re-purchase window for customers with <2 orders — one purchase gives no real cadence,
 *  so recency for them is judged against this default StyleArc window, not tenure/orders. */
export const DEFAULT_CADENCE_DAYS = 60;
/** churnBand thresholds on churnRisk. */
export const CHURN_HIGH = 0.66;
export const CHURN_MEDIUM = 0.33;
/** A customer at/above this purchaseLikelihood is surfaced as "high-intent" / "likely to buy". */
export const PURCHASE_HIGH = 0.66;
/** A latest gap this many× the typical gap counts as "slowing down". */
export const TREND_SLOWING_RATIO = 1.5;

// Persona nudges (bounded, additive). Grounded in the segment meaning, not the model.
const PERSONA_CHURN_DELTA: Record<Persona, number> = {
  DORMANT: 0.12,
  DISCOUNT_HUNTER: 0.05,
  NEW: 0,
  HIGH_SPENDER: -0.05,
  BRAND_LOYAL: -0.12,
};
const PERSONA_BUY_DELTA: Record<Persona, number> = {
  NEW: 0.1, // a one-order new customer is the prime second-purchase target
  BRAND_LOYAL: 0.1,
  DISCOUNT_HUNTER: 0.05,
  HIGH_SPENDER: 0,
  DORMANT: -0.1,
};

export type ChurnBand = "low" | "medium" | "high";

/** What scoreCustomer needs — a structural subset of Customer plus optional order dates for trend. */
export type ScoreInput = {
  persona: Persona;
  ltv: number;
  totalOrders: number;
  lastOrderDate: Date | string | null;
  createdAt: Date | string;
  /** Optional: pass real order timestamps (detail page) to enable the trend signal. */
  orderDates?: (Date | string)[];
};

export type ScoreContext = {
  /** Cohort average LTV, for the monetary-vs-peers signal. Omit → falls back to LTV/VIP_LTV. */
  cohortAvgLtv?: number;
};

export type CustomerScore = {
  churnRisk: number; // 0..1, 2dp
  churnBand: ChurnBand;
  purchaseLikelihood: number; // 0..1, 2dp
  reasons: string[]; // plain-language, cite the real numbers
  signals: {
    daysSinceOrder: number | null;
    cadenceDays: number;
    ordersPerYear: number;
    ltvVsCohort: number | null; // ratio, null if no cohort context
    slowing: boolean; // trend, only true when order dates were supplied
  };
};

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const round2 = (n: number) => Math.round(n * 100) / 100;
const toDate = (d: Date | string) => (typeof d === "string" ? new Date(d) : d);

function bandFor(churnRisk: number): ChurnBand {
  if (churnRisk >= CHURN_HIGH) return "high";
  if (churnRisk >= CHURN_MEDIUM) return "medium";
  return "low";
}

/**
 * Trend signal from real order timestamps: is the latest inter-purchase gap materially larger than
 * their typical (median) gap? Needs ≥3 orders to have both a "latest gap" and a baseline.
 */
export function trendSignal(
  orderDates: (Date | string)[],
  now: Date = new Date()
): { slowing: boolean; lastGapDays: number | null; typicalGapDays: number | null } {
  const times = orderDates
    .map((d) => toDate(d).getTime())
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => a - b);
  if (times.length < 3) return { slowing: false, lastGapDays: null, typicalGapDays: null };

  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) gaps.push((times[i] - times[i - 1]) / DAY_MS);
  // latest gap = time since the most recent order (open-ended), compared to the median historical gap
  const lastGapDays = (now.getTime() - times[times.length - 1]) / DAY_MS;
  const sorted = [...gaps].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const typicalGapDays =
    sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const slowing = typicalGapDays > 0 && lastGapDays >= typicalGapDays * TREND_SLOWING_RATIO;
  return { slowing, lastGapDays, typicalGapDays };
}

export function scoreCustomer(
  c: ScoreInput,
  ctx: ScoreContext = {},
  now: Date = new Date()
): CustomerScore {
  const created = toDate(c.createdAt).getTime();
  const tenureDays = Math.max(1, (now.getTime() - created) / DAY_MS);
  const tenureYears = tenureDays / 365;
  // Personal cadence only means something for repeat buyers; a 0/1-order customer is judged against
  // the expected re-purchase window instead (otherwise their cadence == tenure and nothing looks late).
  const cadenceDays = c.totalOrders >= 2 ? tenureDays / c.totalOrders : DEFAULT_CADENCE_DAYS;
  const ordersPerYear = c.totalOrders / Math.max(tenureYears, MIN_CADENCE_DAYS / 365);

  const daysSinceOrder = c.lastOrderDate
    ? (now.getTime() - toDate(c.lastOrderDate).getTime()) / DAY_MS
    : null;

  // Recency (0 = fresh, 1 = badly overdue relative to their own cadence)
  let recencyScore: number;
  if (daysSinceOrder == null) {
    recencyScore = 0.85; // registered, never ordered → high risk, but not certain (could be brand-new)
  } else {
    const overdue = daysSinceOrder / Math.max(cadenceDays, MIN_CADENCE_DAYS);
    recencyScore = clamp01((overdue - 0.5) / 2.5);
  }

  // Frequency (0 = one-off, 1 = frequent)
  const freqScore = clamp01(ordersPerYear / TARGET_ORDERS_PER_YEAR);

  // Monetary (0 = low value, 1 = valuable) — vs cohort if we have it, else vs the VIP threshold
  const ltvVsCohort = ctx.cohortAvgLtv && ctx.cohortAvgLtv > 0 ? c.ltv / ctx.cohortAvgLtv : null;
  const monScore =
    ltvVsCohort != null ? clamp01(ltvVsCohort / 2) : clamp01(c.ltv / VIP_LTV);

  // Optional trend enhancer (only when real order dates were supplied)
  const trend = c.orderDates?.length
    ? trendSignal(c.orderDates, now)
    : { slowing: false, lastGapDays: null, typicalGapDays: null };

  let churnRisk =
    0.55 * recencyScore +
    0.3 * (1 - freqScore) +
    0.15 * (1 - monScore) +
    PERSONA_CHURN_DELTA[c.persona];
  if (trend.slowing) churnRisk += 0.08;
  churnRisk = clamp01(churnRisk);

  const purchaseLikelihood = clamp01(
    0.5 * (1 - recencyScore) + 0.35 * freqScore + 0.15 * monScore + PERSONA_BUY_DELTA[c.persona]
  );

  return {
    churnRisk: round2(churnRisk),
    churnBand: bandFor(churnRisk),
    purchaseLikelihood: round2(purchaseLikelihood),
    reasons: buildReasons({
      daysSinceOrder,
      cadenceDays,
      ordersPerYear,
      tenureDays,
      ltv: c.ltv,
      ltvVsCohort,
      cohortAvgLtv: ctx.cohortAvgLtv,
      trend,
    }),
    signals: {
      daysSinceOrder: daysSinceOrder == null ? null : Math.round(daysSinceOrder),
      cadenceDays: Math.round(cadenceDays),
      ordersPerYear: round2(ordersPerYear),
      ltvVsCohort: ltvVsCohort == null ? null : round2(ltvVsCohort),
      slowing: trend.slowing,
    },
  };
}

function inrShort(n: number): string {
  return "₹" + new Intl.NumberFormat("en-IN").format(Math.round(n));
}

function buildReasons(s: {
  daysSinceOrder: number | null;
  cadenceDays: number;
  ordersPerYear: number;
  tenureDays: number;
  ltv: number;
  ltvVsCohort: number | null;
  cohortAvgLtv?: number;
  trend: { slowing: boolean; lastGapDays: number | null; typicalGapDays: number | null };
}): string[] {
  const reasons: string[] = [];
  const cadence = Math.round(s.cadenceDays);

  // Recency
  if (s.daysSinceOrder == null) {
    reasons.push("No orders on record yet.");
  } else {
    const days = Math.round(s.daysSinceOrder);
    const ratio = cadence > 0 ? s.daysSinceOrder / cadence : 0;
    if (ratio >= 1.5) {
      reasons.push(`Last order ${days}d ago vs ~${cadence}d typical cadence (${ratio.toFixed(1)}× overdue).`);
    } else {
      reasons.push(`Last order ${days}d ago — within their ~${cadence}d cadence.`);
    }
  }

  // Frequency
  const months = Math.max(1, Math.round(s.tenureDays / 30));
  reasons.push(`≈${s.ordersPerYear.toFixed(1)} orders/year over ${months}mo tenure.`);

  // Monetary
  if (s.ltvVsCohort != null && s.cohortAvgLtv) {
    reasons.push(
      `${inrShort(s.ltv)} LTV — ${s.ltvVsCohort.toFixed(1)}× the ${inrShort(s.cohortAvgLtv)} cohort average.`
    );
  } else {
    reasons.push(`${inrShort(s.ltv)} lifetime value.`);
  }

  // Trend
  if (s.trend.slowing && s.trend.lastGapDays != null && s.trend.typicalGapDays != null) {
    reasons.push(
      `Buying less often lately — last gap ${Math.round(s.trend.lastGapDays)}d vs ~${Math.round(
        s.trend.typicalGapDays
      )}d typical.`
    );
  }

  return reasons;
}

/** Convenience for callers scoring a real Customer row (Customer is a superset of ScoreInput). */
export function scoreFromCustomer(
  c: Pick<Customer, "persona" | "ltv" | "totalOrders" | "lastOrderDate" | "createdAt">,
  ctx?: ScoreContext,
  now?: Date
): CustomerScore {
  return scoreCustomer(c, ctx, now);
}
