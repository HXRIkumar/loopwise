/**
 * HMAC request signing — the contract shared with the CRM, so neither side acts on a request from
 * someone who merely knows the URL:
 *   x-loopwise-signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<METHOD>.<path>.<raw body>")>
 * The timestamp is inside the MAC and must be within ±300 s of now, so a captured request can't be
 * replayed later; the method and path are inside it too, so it can't be replayed against a different
 * endpoint either (a replay of the same /send/batch inside the window is harmless: sends are
 * idempotent per communication). Verification runs over the RAW bytes received (a re-serialized
 * object can differ in key order/whitespace) and compares in constant time.
 */
import { createHmac, timingSafeEqual } from "crypto";

export const SIGNATURE_HEADER = "x-loopwise-signature";
export const SIGNATURE_TOLERANCE_SECONDS = 300;

/** What the MAC covers besides the timestamp. `path` is the URL pathname, without the query string. */
export type SignedRequest = { method: string; path: string; body: string | Buffer };

const nowSeconds = () => Math.floor(Date.now() / 1000);

export function computeSignature(secret: string, t: number, req: SignedRequest): string {
  return createHmac("sha256", secret).update(`${t}.${req.method.toUpperCase()}.${req.path}.`).update(req.body).digest("hex");
}

/** Header value for an outgoing request. */
export function signatureHeader(secret: string, req: SignedRequest, t: number = nowSeconds()): string {
  return `t=${t},v1=${computeSignature(secret, t, req)}`;
}

/** Headers for an outgoing JSON POST to `url` on the CRM — signed when a secret is configured (else dev mode). */
export function jsonHeaders(url: string, body: string, secret: string | undefined): Record<string, string> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (secret) headers[SIGNATURE_HEADER] = signatureHeader(secret, { method: "POST", path: new URL(url).pathname, body });
  return headers;
}

export type VerifyResult = { ok: true } | { ok: false; reason: string };

export function verifySignature(
  secret: string,
  header: string | undefined,
  req: SignedRequest,
  now: number = nowSeconds()
): VerifyResult {
  if (!header) return { ok: false, reason: "missing signature" };
  const fields = new Map(
    header.split(",").map((part) => {
      const i = part.indexOf("=");
      return [part.slice(0, i).trim(), part.slice(i + 1).trim()] as const;
    })
  );
  const t = fields.get("t");
  const v1 = fields.get("v1");
  if (!t || !/^\d+$/.test(t) || !v1 || !/^[0-9a-f]{64}$/i.test(v1)) {
    return { ok: false, reason: "malformed signature" };
  }
  if (Math.abs(now - Number(t)) > SIGNATURE_TOLERANCE_SECONDS) {
    return { ok: false, reason: "timestamp outside tolerance" };
  }
  const expected = Buffer.from(computeSignature(secret, Number(t), req), "hex");
  if (!timingSafeEqual(expected, Buffer.from(v1, "hex"))) return { ok: false, reason: "signature mismatch" };
  return { ok: true };
}
