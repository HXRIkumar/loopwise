/**
 * HMAC request signing — the contract shared with the CRM, so neither side acts on a request from
 * someone who merely knows the URL:
 *   x-loopwise-signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>
 * The timestamp is inside the MAC and must be within ±300 s of now, so a captured request can't be
 * replayed later. Verification runs over the RAW bytes received (a re-serialized object can differ in
 * key order/whitespace) and compares in constant time.
 */
import { createHmac, timingSafeEqual } from "crypto";

export const SIGNATURE_HEADER = "x-loopwise-signature";
export const SIGNATURE_TOLERANCE_SECONDS = 300;

const nowSeconds = () => Math.floor(Date.now() / 1000);

export function computeSignature(secret: string, t: number, body: string | Buffer): string {
  return createHmac("sha256", secret).update(`${t}.`).update(body).digest("hex");
}

/** Header value for an outgoing request whose body is exactly `body`. */
export function signatureHeader(secret: string, body: string, t: number = nowSeconds()): string {
  return `t=${t},v1=${computeSignature(secret, t, body)}`;
}

/** Headers for an outgoing JSON POST to the CRM — signed when a secret is configured (else dev mode). */
export function jsonHeaders(body: string, secret: string | undefined): Record<string, string> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (secret) headers[SIGNATURE_HEADER] = signatureHeader(secret, body);
  return headers;
}

export type VerifyResult = { ok: true } | { ok: false; reason: string };

export function verifySignature(
  secret: string,
  header: string | undefined,
  rawBody: string | Buffer,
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
  const expected = Buffer.from(computeSignature(secret, Number(t), rawBody), "hex");
  if (!timingSafeEqual(expected, Buffer.from(v1, "hex"))) return { ok: false, reason: "signature mismatch" };
  return { ok: true };
}
