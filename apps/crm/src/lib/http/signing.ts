/**
 * HMAC request signing between the CRM and the channel service (same contract both sides):
 *   x-loopwise-signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<METHOD>.<path>.<raw body>")>
 * The timestamp is inside the MAC and must be within ±300 s, so a captured request can't be replayed
 * later. The method and path are inside it too, so a signature captured on one endpoint can't be
 * replayed against another with the same body. Verification runs over the raw body and compares in
 * constant time.
 *
 * WEBHOOK_SIGNING_SECRET unset = dev mode: unsigned requests are accepted (with a one-time warning)
 * so local setups keep working. In production a missing secret fails CLOSED (503 + an error log), so a
 * forgotten env var can never silently open the service endpoints.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { logger } from "@/lib/logger";

export const SIGNATURE_HEADER = "x-loopwise-signature";
export const SIGNATURE_TOLERANCE_SECONDS = 300;

/** What the MAC covers besides the timestamp. `path` is the URL pathname, without the query string. */
export type SignedRequest = { method: string; path: string; body: string };

const nowSeconds = () => Math.floor(Date.now() / 1000);

export function computeSignature(secret: string, t: number, req: SignedRequest): string {
  return createHmac("sha256", secret).update(`${t}.${req.method.toUpperCase()}.${req.path}.${req.body}`).digest("hex");
}

export function signatureHeader(secret: string, req: SignedRequest, t: number = nowSeconds()): string {
  return `t=${t},v1=${computeSignature(secret, t, req)}`;
}

/** Headers for an outgoing signed JSON POST to `url` (unsigned when no secret is configured). */
export function signedJsonHeaders(url: string, body: string, secret = process.env.WEBHOOK_SIGNING_SECRET): Record<string, string> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (secret) headers[SIGNATURE_HEADER] = signatureHeader(secret, { method: "POST", path: new URL(url).pathname, body });
  return headers;
}

export type VerifyResult = { ok: true } | { ok: false; reason: string };

export function verifySignature(secret: string, header: string | null | undefined, req: SignedRequest, now = nowSeconds()): VerifyResult {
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
  const expected = Buffer.from(computeSignature(secret, Number(t), req), "hex");
  if (!timingSafeEqual(expected, Buffer.from(v1, "hex"))) return { ok: false, reason: "signature mismatch" };
  return { ok: true };
}

let warnedUnsigned = false;

/**
 * Verify a service-to-service request. Returns null when it may proceed, or an error Response:
 * 401 for a missing/invalid/stale signature, 503 when production has no secret configured.
 * The caller passes the raw body it already read (the body stream can only be read once).
 */
export function checkSignedRequest(req: Request, rawBody: string, secret = process.env.WEBHOOK_SIGNING_SECRET): Response | null {
  const path = new URL(req.url).pathname;
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      logger.error({ path }, "WEBHOOK_SIGNING_SECRET is not set in production: refusing service requests until it is");
      return Response.json(
        { error: { code: "signing_not_configured", message: "service request signing is not configured" } },
        { status: 503 }
      );
    }
    if (!warnedUnsigned) {
      warnedUnsigned = true;
      logger.warn("WEBHOOK_SIGNING_SECRET is not set: accepting unsigned service requests (dev mode)");
    }
    return null;
  }
  const result = verifySignature(secret, req.headers.get(SIGNATURE_HEADER), { method: req.method, path, body: rawBody });
  if (result.ok) return null;
  logger.warn({ path, reason: result.reason }, "rejected unsigned/invalid service request");
  return Response.json({ error: { code: "invalid_signature", message: "invalid or missing request signature" } }, { status: 401 });
}
