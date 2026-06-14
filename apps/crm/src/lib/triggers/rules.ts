/**
 * Trigger-based campaign PROPOSALS — PURE rules engine (Item 7). No DB, no LLM, so it's unit-testable
 * (the same pattern as lib/opportunities.ts). It reads aggregate signals computed from REAL customers
 * + their predictive scores (Item 5) and emits `TriggerSuggestion[]`.
 *
 * The autonomous-but-SAFE model: Loop autonomously DETECTS these situations and PREPARES a proposal
 * (audience + recommended channel + a ready-to-run prompt that lands in the existing propose → approve
 * → fire flow). It never sends anything — each suggestion's "Review & propose" deep-links a human into
 * the agent, who approves. Triggers stage work; humans ship it.
 */
import { inr } from "@/lib/utils";

export type TriggerKind =
  | "vip-churn-winback"
  | "new-highintent-second-purchase"
  | "highvalue-lapsing-reengage"
  | "loyal-highintent-reward";

/** Per-rule aggregate computed by the loader from scored customers + the channel recommendation. */
export type TriggerSignal = {
  count: number;
  value: number; // ₹ at stake (sum of LTV in the matched set)
  channelLabel: string | null; // from recommendChannel() — null on cold-start
  channelReason: string | null;
};

export type TriggerSuggestion = {
  id: TriggerKind;
  title: string;
  rationale: string; // grounded — cites the real count + value (+ channel when known)
  count: number;
  value: number;
  channelLabel: string | null;
  channelReason: string | null; // shown on the card; kept OUT of the prompt to stay concise
  suggestedPrompt: string; // prefills /loop; the agent proposes, a human approves (never auto-sends)
};

/** A campaign for one or two people isn't worth a "trigger"; only surface a real cohort. Documented. */
export const MIN_TRIGGER_COUNT = 3;

type RuleMeta = {
  title: string;
  rationale: (s: TriggerSignal) => string;
  prompt: (s: TriggerSignal) => string;
};

function channelClause(s: TriggerSignal): string {
  return s.channelLabel ? ` Recommended channel: ${s.channelLabel}.` : "";
}

const RULES: Record<TriggerKind, RuleMeta> = {
  "vip-churn-winback": {
    title: "Win back at-risk VIPs",
    rationale: (s) =>
      `${s.count} VIP customers have entered high churn risk — ${inr(s.value)} in lifetime value is at stake.`,
    prompt: (s) =>
      `Propose a win-back campaign for our ${s.count} VIP customers at high churn risk (high LTV, lapsing).${channelClause(
        s
      )} Show your reasoning.`,
  },
  "new-highintent-second-purchase": {
    title: "Convert high-intent new customers",
    rationale: (s) =>
      `${s.count} new customers are showing high purchase intent — a second-purchase nudge is the cheapest retention win.`,
    prompt: (s) =>
      `Propose a second-purchase nudge for our ${s.count} new customers with high purchase likelihood.${channelClause(
        s
      )} Show your reasoning.`,
  },
  "highvalue-lapsing-reengage": {
    title: "Re-engage lapsing mid-value customers",
    rationale: (s) =>
      `${s.count} mid-value customers are slipping into high churn risk — ${inr(s.value)} in lifetime value at risk.`,
    prompt: (s) =>
      `Propose a re-engagement campaign for our ${s.count} mid-value customers entering high churn risk.${channelClause(
        s
      )} Show your reasoning.`,
  },
  "loyal-highintent-reward": {
    title: "Reward loyal, ready-to-buy customers",
    rationale: (s) =>
      `${s.count} brand-loyal customers are highly likely to buy again — a loyalty reward lifts repeat revenue.`,
    prompt: (s) =>
      `Propose a loyalty-reward campaign for our ${s.count} brand-loyal customers with high purchase likelihood.${channelClause(
        s
      )} Show your reasoning.`,
  },
};

/**
 * Shape per-rule signals into suggestions. Only rules with a real cohort (count ≥ MIN_TRIGGER_COUNT)
 * surface; sorted by ₹ at stake (highest first) so the most valuable proposal leads.
 */
export function evaluateTriggers(
  signals: Partial<Record<TriggerKind, TriggerSignal>>
): TriggerSuggestion[] {
  const out: TriggerSuggestion[] = [];
  for (const kind of Object.keys(RULES) as TriggerKind[]) {
    const s = signals[kind];
    if (!s || s.count < MIN_TRIGGER_COUNT) continue;
    const meta = RULES[kind];
    out.push({
      id: kind,
      title: meta.title,
      rationale: meta.rationale(s),
      count: s.count,
      value: s.value,
      channelLabel: s.channelLabel,
      channelReason: s.channelReason,
      suggestedPrompt: meta.prompt(s),
    });
  }
  return out.sort((a, b) => b.value - a.value);
}
