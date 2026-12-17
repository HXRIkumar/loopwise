/**
 * Channel simulator — builds a message's lifecycle timeline (the source of the system's
 * out-of-order behavior). Per channel it rolls outcomes against per-channel probability profiles
 * (CHANNEL_PROFILES) so WhatsApp/SMS/Email/RCS genuinely differ, then assigns each event an
 * independent random delay (EVENT_DELAY_MIN/MAX_MS). Because the events are scheduled as separate
 * timers, receipts arrive at the CRM OUT OF ORDER and sometimes duplicated — exactly what the pure
 * reducer (crm/src/lib/reducer.ts) is built to reconcile. occurredAt is the true chronological order.
 *
 * providerEventId is DETERMINISTIC — hash(communicationId, stage) — not random: a communication has
 * at most one event per stage, so if the same send is ever processed twice, its events carry the same
 * ids and collapse at the receipt queue (job id) and at the CRM (UNIQUE providerEventId).
 */
import { createHash } from "crypto";
import { CHANNEL_PROFILES, CONFIG, type Channel, type LifecycleStatus } from "./config";

/** A uuid-shaped id from sha256(input): stable across processes and restarts (pg-boss job ids are uuids). */
export function stableUuid(input: string): string {
  const h = createHash("sha256").update(input).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/** The id of a communication's event at `stage` — the same on every run, so duplicates dedupe. */
export function providerEventId(communicationId: string, stage: LifecycleStatus): string {
  return stableUuid(`${communicationId}:${stage}`);
}

export type SimEvent = {
  providerEventId: string;
  type: LifecycleStatus;
  occurredAt: string; // ISO — TRUE chronological order (monotonic)
  final: boolean;
  delayMs: number; // when to POST it (random) → arrivals are OUT OF ORDER
};

const rand = () => Math.random();
const between = (min: number, max: number) => min + Math.random() * (max - min);

/**
 * Roll the channel's probabilities to decide how far this message gets through the funnel,
 * then materialise one event per reached stage. occurredAt is monotonic (real order); each
 * event's delayMs is independently random, so the POSTs land out of order.
 */
export function buildTimeline(
  communicationId: string,
  channel: Channel,
  delays: { minMs: number; maxMs: number } = { minMs: CONFIG.eventDelayMinMs, maxMs: CONFIG.eventDelayMaxMs }
): SimEvent[] {
  const p = CHANNEL_PROFILES[channel];

  const stages: LifecycleStatus[] = ["SENT"];
  if (rand() < p.delivered) {
    stages.push("DELIVERED");
    if (rand() < p.opened) {
      stages.push("OPENED");
      if (rand() < p.readOfOpened) {
        stages.push("READ");
        if (rand() < p.clickedOfRead) {
          stages.push("CLICKED");
          if (rand() < p.convertedOfClicked) {
            stages.push("CONVERTED");
          }
        }
      }
    }
  } else {
    stages.push("FAILED"); // never delivered — terminal
  }

  const base = Date.now();
  let cursor = base;
  return stages.map((type, i) => {
    cursor += Math.round(between(150, 1500)); // realistic gap between stages
    return {
      providerEventId: providerEventId(communicationId, type),
      type,
      occurredAt: new Date(cursor).toISOString(),
      final: i === stages.length - 1,
      delayMs: Math.round(between(delays.minMs, delays.maxMs)),
    };
  });
}
