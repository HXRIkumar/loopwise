/**
 * HMAC request signing between the CRM and the channel service (same contract both sides):
 *   x-loopwise-signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>
 * The timestamp is inside the MAC and must be within ±300 s, so a captured request can't be replayed
 * later. Verification runs over the raw body and compares in constant time.
 *
 * WEBHOOK_SIGNING_SECRET unset = dev mode: unsigned requests are accepted (with a one-time warning)
 * so local setups keep working. Set it in every deployed environment.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { logger } from "@/lib/logger";

export const SIGNATURE_HEADER = "x-loopwise-signature";
export const SIGNATURE_TOLERANCE_SECONDS = 300;

const nowSeconds = () => Math.floor(Date.now() / 1000);

export function computeSignature(secret: string, t: number, body: string): string {
  return createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
}

export function signatureHeader(secret: string, body: string, t: number = nowSeconds()): string {
  return `t=${t},v1=${computeSignature(secret, t, body)}`;
}

/** Headers for an outgoing signed JSON POST (unsigned when no secret is configured). */
export function signedJsonHeaders(body: string, secret = process.env.WEBHOOK_SIGNING_SECRET): Record<string, string> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (secret) headers[SIGNATURE_HEADER] = signatureHeader(secret, body);
  return headers;
}

export type VerifyResult = { ok: true } | { ok: false; reason: string };

export function verifySignature(secret: string, header: string | null | undefined, rawBody: string, now = nowSeconds()): VerifyResult {
  if (!header) return { ok: false, reason: "missing signature" };
  const fields = new Map(
    header.split(",").map((part) => {
      const i = part.indexOf("=");
      return [part.slice(0, i).trim(), part.slice(i + 1).trim()] as const;
    })
  );
  const t = fields.get("t");
  const v1 = fields.get("v1");
  if (!t || !/^\d+$/.test(t) || !v1 || !/^[0-9a-f]{64}$/i.test(v1)) return { ok: false, reason: "malformed signature" };
  if (Math.abs(now - Number(t)) > SIGNATURE_TOLERANCE_SECONDS) return { ok: false, reason: "timestamp outside tolerance" };
  const expected = Buffer.from(computeSignature(secret, Number(t), rawBody), "hex");
  if (!timingSafeEqual(expected, Buffer.from(v1, "hex"))) return { ok: false, reason: "signature mismatch" };
  return { ok: true };
}

let warnedUnsigned = false;

/**
 * Verify a service-to-service request. Returns null when it may proceed, or a 401 Response.
 * The caller passes the raw body it already read (the body stream can only be read once).
 */
export function checkSignedRequest(req: Request, rawBody: string, secret = process.env.WEBHOOK_SIGNING_SECRET): Response | null {
  if (!secret) {
    if (!warnedUnsigned) {
      warnedUnsigned = true;
      logger.warn("WEBHOOK_SIGNING_SECRET is not set: accepting unsigned service requests (dev mode)");
    }
    return null;
  }
  const result = verifySignature(secret, req.headers.get(SIGNATURE_HEADER), rawBody);
  if (result.ok) return null;
  logger.warn({ path: new URL(req.url).pathname, reason: result.reason }, "rejected unsigned/invalid service request");
  return Response.json({ error: { code: "invalid_signature", message: "invalid or missing request signature" } }, { status: 401 });
}
