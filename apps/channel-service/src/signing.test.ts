import { describe, it, expect } from "vitest";
import { computeSignature, jsonHeaders, signatureHeader, verifySignature, SIGNATURE_HEADER } from "./signing";

// The shared test vector — the CRM's implementation (crm/src/lib/http/signing.test.ts) must produce
// the same v1 for these inputs. The MAC covers "<t>.<METHOD>.<path>.<raw body>".
const SECRET = "whsec_test_vector";
const T = 1700000000;
const REQ = { method: "POST", path: "/api/receipts", body: '{"communicationId":"c1","type":"SENT"}' };
const V1 = "546ac8694943266c531e02c451385d97553fa99d19a4b8d3b5bdad6170cea100";

describe("HMAC signing", () => {
  it("matches the shared CRM test vector", () => {
    expect(computeSignature(SECRET, T, REQ)).toBe(V1);
    expect(signatureHeader(SECRET, REQ, T)).toBe(`t=${T},v1=${V1}`);
  });

  it("verifies a valid signature over the raw body (string or Buffer)", () => {
    expect(verifySignature(SECRET, `t=${T},v1=${V1}`, REQ, T)).toEqual({ ok: true });
    expect(verifySignature(SECRET, `t=${T},v1=${V1}`, { ...REQ, body: Buffer.from(REQ.body) }, T + 299)).toEqual({ ok: true });
  });

  it("rejects a tampered body, timestamp, signature or wrong secret", () => {
    const tamperedBody = { ...REQ, body: REQ.body.replace("SENT", "READ") };
    expect(verifySignature(SECRET, `t=${T},v1=${V1}`, tamperedBody, T)).toMatchObject({ ok: false });
    expect(verifySignature(SECRET, `t=${T + 1},v1=${V1}`, REQ, T)).toMatchObject({ ok: false });
    expect(verifySignature(SECRET, `t=${T},v1=${V1.replace(/^5/, "e")}`, REQ, T)).toMatchObject({ ok: false });
    expect(verifySignature("whsec_other", `t=${T},v1=${V1}`, REQ, T)).toMatchObject({ ok: false });
  });

  it("binds the signature to method and path: a captured signature can't be replayed on another endpoint", () => {
    expect(verifySignature(SECRET, `t=${T},v1=${V1}`, { ...REQ, path: "/api/stress" }, T)).toEqual({ ok: false, reason: "signature mismatch" });
    expect(verifySignature(SECRET, `t=${T},v1=${V1}`, { ...REQ, method: "PUT" }, T)).toEqual({ ok: false, reason: "signature mismatch" });
  });

  it("rejects a stale or future timestamp beyond 300 s, even with a correct MAC", () => {
    expect(verifySignature(SECRET, `t=${T},v1=${V1}`, REQ, T + 301)).toEqual({
      ok: false,
      reason: "timestamp outside tolerance",
    });
    expect(verifySignature(SECRET, `t=${T},v1=${V1}`, REQ, T - 301)).toMatchObject({ ok: false });
  });

  it("rejects a missing or malformed header", () => {
    expect(verifySignature(SECRET, undefined, REQ, T)).toEqual({ ok: false, reason: "missing signature" });
    for (const header of ["", "garbage", `t=${T}`, `v1=${V1}`, `t=abc,v1=${V1}`, `t=${T},v1=${V1}zz`]) {
      expect(verifySignature(SECRET, header, REQ, T)).toMatchObject({ ok: false });
    }
  });

  it("jsonHeaders signs POST + the URL's pathname, and leaves the request unsigned without a secret", () => {
    const body = '{"count":5}';
    const headers = jsonHeaders("https://crm.example.com/api/stress?x=1", body, SECRET);
    expect(verifySignature(SECRET, headers[SIGNATURE_HEADER], { method: "POST", path: "/api/stress", body })).toEqual({ ok: true });
    expect(jsonHeaders("https://crm.example.com/api/stress", body, undefined)).not.toHaveProperty(SIGNATURE_HEADER);
  });
});
