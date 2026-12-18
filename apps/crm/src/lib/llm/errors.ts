/**
 * Typed model-provider failures. Callers (the agent's degraded reply, the circuit breaker, AI Ops)
 * branch on `kind`, never on string-matching an error message.
 *
 *   quota_exhausted — the account is out of credits/quota. Retrying can't help; fail fast.
 *   auth            — the key is invalid/revoked. Retrying can't help; fail fast.
 *   rate_limited    — transient 429s that outlasted the retries.
 *   unavailable     — 5xx / timeouts / network errors that outlasted the retries.
 *   bad_request     — a 4xx caused by the request itself.
 */
export type LLMErrorKind = "quota_exhausted" | "auth" | "rate_limited" | "unavailable" | "bad_request";

export class LLMError extends Error {
  constructor(
    readonly kind: LLMErrorKind,
    message: string,
    readonly status?: number
  ) {
    super(message);
    this.name = "LLMError";
  }

  /** Worth retrying later (not within this request): the condition is expected to clear by itself. */
  get transient(): boolean {
    return this.kind === "rate_limited" || this.kind === "unavailable";
  }
}

/** The account is out of credits: waiting won't help. (Not a bare "billing": that's too broad.) */
const QUOTA = /insufficient_quota|credit_balance_exhausted|billing_hard_limit|billing_not_active|exceeded your current quota/i;
/**
 * …unless the message names a time window. Gemini reports per-minute limits as RESOURCE_EXHAUSTED
 * with "quota exceeded" wording; those clear by themselves.
 */
const RATE_WINDOW = /per[ _-]?(minute|second)|PerMinute|PerSecond|retry in \d|retryDelay/i;
const RATE = /RESOURCE_EXHAUSTED|\b429\b|rate[ _-]?limit/i;

/** A daily quota is spent: "retry in 21s" may still appear, but waiting seconds won't help. */
const DAILY = /per[ _-]?day|PerDay|daily (limit|quota)/i;

const isQuota = (text: string) => QUOTA.test(text) && (DAILY.test(text) || !RATE_WINDOW.test(text));

/**
 * Classify a non-OK HTTP response from an OpenAI-compatible API. Quota exhaustion arrives as a 429
 * too, so the status alone is not enough: the error code says whether waiting will ever help.
 */
export function classifyHttpError(status: number, body: string): LLMErrorKind {
  if (status === 401 || status === 403 || /invalid_api_key|incorrect api key/i.test(body)) return "auth";
  if (isQuota(body)) return "quota_exhausted";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "unavailable";
  return "bad_request";
}

export function errorKindOf(e: unknown): LLMErrorKind {
  if (e instanceof LLMError) return e.kind;
  const m = e instanceof Error ? e.message : String(e);
  if (isQuota(m)) return "quota_exhausted";
  if (RATE.test(m)) return "rate_limited";
  return "unavailable";
}
