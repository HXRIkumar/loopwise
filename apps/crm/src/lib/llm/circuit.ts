/**
 * Circuit breaker around a provider. When the account is out of quota or the key is rejected,
 * every further call would fail the same way: the breaker OPENS and fails fast for a cooldown
 * instead of sending (and retrying) requests that cannot succeed. Repeated outages (5xx, timeouts)
 * open it briefly too, so a struggling provider isn't hammered by every waiting user.
 *
 *   closed ──quota/auth──▶ open (QUOTA cooldown) ──cooldown over──▶ half-open
 *   closed ──N consecutive outages──▶ open (short cooldown) ──cooldown over──▶ half-open
 *   half-open: ONE request probes the provider while the rest keep failing fast (so a cooldown
 *   ending doesn't release every waiting user at once); success closes it, failure re-opens it.
 */
import type { LLMProvider, LLMTurn, RunTurnInput } from "./types";
import { LLMError, errorKindOf } from "./errors";

export type CircuitState = {
  open: boolean;
  until: number | null;
  reason: string | null;
  kind: LLMError["kind"] | null;
  /** cooldown over and one request is testing the provider */
  probing?: boolean;
};

export type CircuitOptions = {
  /** cooldown after quota exhaustion / auth failure (default 5 min) */
  hardCooldownMs?: number;
  /** consecutive outages that open the circuit (default 3) */
  failureThreshold?: number;
  /** cooldown after repeated outages (default 30 s) */
  softCooldownMs?: number;
  now?: () => number;
};

export type BreakerProvider = LLMProvider & { circuit(): CircuitState };

export function withCircuitBreaker(inner: LLMProvider, opts: CircuitOptions = {}): BreakerProvider {
  const hard = opts.hardCooldownMs ?? Number(process.env.LLM_QUOTA_COOLDOWN_MS ?? 5 * 60_000);
  const threshold = opts.failureThreshold ?? 3;
  const soft = opts.softCooldownMs ?? 30_000;
  const now = opts.now ?? Date.now;

  let openUntil = 0;
  let last: LLMError | null = null;
  let consecutiveOutages = 0;
  let probing = false;

  const open = (err: LLMError, ms: number) => {
    openUntil = now() + ms;
    last = err;
  };

  return {
    name: inner.name,
    model: inner.model,
    circuit(): CircuitState {
      const isOpen = now() < openUntil || probing;
      return {
        open: isOpen,
        until: now() < openUntil ? openUntil : null,
        reason: isOpen ? (last?.message.slice(0, 200) ?? null) : null,
        kind: isOpen ? (last?.kind ?? null) : null,
        ...(probing && { probing: true }),
      };
    },
    async runTurn(input: RunTurnInput): Promise<LLMTurn> {
      const halfOpen = last !== null && now() >= openUntil;
      if (last && (now() < openUntil || (halfOpen && probing))) {
        const why = probing ? "a probe request is testing the provider" : `until ${new Date(openUntil).toISOString()}`;
        throw new LLMError(last.kind, `circuit open (${last.kind}), ${why}: not calling ${inner.name}`, last.status);
      }
      if (halfOpen) probing = true;
      try {
        const turn = await inner.runTurn(input);
        consecutiveOutages = 0;
        last = null;
        openUntil = 0;
        return turn;
      } catch (e) {
        const kind = errorKindOf(e);
        const err = e instanceof LLMError ? e : new LLMError(kind, e instanceof Error ? e.message : String(e));
        if (kind === "quota_exhausted" || kind === "auth") {
          open(err, hard);
        } else if (halfOpen && (kind === "unavailable" || kind === "rate_limited")) {
          open(err, soft); // the probe failed: stay open a little longer
        } else if (halfOpen) {
          last = null; // the provider answered (a bad request is the request's fault): close
          openUntil = 0;
        } else if (kind === "unavailable") {
          consecutiveOutages++;
          if (consecutiveOutages >= threshold) {
            open(err, soft);
            consecutiveOutages = 0;
          }
        }
        throw err;
      } finally {
        if (halfOpen) probing = false;
      }
    },
  };
}
