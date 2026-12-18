/**
 * What the agent carries from one turn of a conversation to the next, sealed with an HMAC: the
 * client holds it and sends it back, but can't write it. No table is needed, and a token only
 * opens for the user it was issued to.
 *
 *   summary   model-written summary of the turns already folded away (context compaction)
 *   evidence  numbers that earlier tool calls in this conversation computed, so a follow-up
 *             ("why WhatsApp?") can restate them without the verifier calling them invented
 *
 * Before this, the client sent the summary as plain text. A hand-made request could put any text
 * into the system prompt, and any number in it counted as grounded.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { toolEvidence, type RunLike } from "./grounding";

export type ConversationState = {
  v: 1;
  userId: string | null;
  summary: string | null;
  evidence: number[];
};

export const EMPTY_STATE: ConversationState = { v: 1, userId: null, summary: null, evidence: [] };

/** Keep the most recent numbers; a long conversation shouldn't grow the token without bound. */
export const MAX_EVIDENCE = 300;

function key(): Buffer | null {
  const secret = process.env.AUTH_SECRET;
  // a key derived for this purpose only, so a state token can never pass as a session (or vice versa)
  return secret ? createHmac("sha256", secret).update("loopwise:conversation-state:v1").digest() : null;
}

const mac = (k: Buffer, body: string) => createHmac("sha256", k).update(body).digest("base64url");

/** Seal state for the client. Null when AUTH_SECRET is unset (then nothing carries over). */
export function sealState(state: ConversationState): string | null {
  const k = key();
  if (!k) return null;
  const body = Buffer.from(JSON.stringify(state)).toString("base64url");
  return `${body}.${mac(k, body)}`;
}

/** Open a token from the client. Anything tampered, malformed or issued to someone else → null. */
export function openState(token: string | null | undefined, userId: string | null): ConversationState | null {
  const k = key();
  if (!token || !k) return null;
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return null;
  const expected = Buffer.from(mac(k, body));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const s = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as ConversationState;
    if (s.v !== 1 || s.userId !== userId) return null;
    return {
      v: 1,
      userId: s.userId,
      summary: typeof s.summary === "string" ? s.summary : null,
      evidence: Array.isArray(s.evidence) ? s.evidence.filter((n) => typeof n === "number" && Number.isFinite(n)) : [],
    };
  } catch {
    return null;
  }
}

/** Add this run's numbers to the conversation's, newest kept when over the cap. */
export function mergeEvidence(previous: number[], next: number[]): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  // walk newest first so the cap drops the oldest numbers
  for (const n of [...next].reverse().concat([...previous].reverse())) {
    const r = Math.round(n * 10_000) / 10_000;
    if (seen.has(r)) continue;
    seen.add(r);
    out.push(r);
    if (out.length >= MAX_EVIDENCE) break;
  }
  return out.reverse();
}

/**
 * The state after a run: this run's summary, plus the numbers its tools computed added to the
 * conversation's. Shared by the app (runAgent) and the multi-turn evals, so both carry it alike.
 */
export function carryState(
  prior: ConversationState | null,
  userId: string | null,
  summary: string | null,
  toolTrace: RunLike["toolTrace"]
): ConversationState {
  return { v: 1, userId, summary, evidence: mergeEvidence(prior?.evidence ?? [], toolEvidence(toolTrace)) };
}
