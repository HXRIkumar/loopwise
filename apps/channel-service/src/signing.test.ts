import { describe, it, expect } from "vitest";
import { computeSignature, signatureHeader, verifySignature } from "./signing";

// The shared test vector — the CRM's implementation must produce the same v1 for these inputs.
const SECRET = "whsec_test_vector";
const T = 1700000000;
const BODY = '{"communicationId":"c1","type":"SENT"}';
const V1 = "d3b320d3c2476371d9b7365ef2df66790a6b3e14925ac16af952f6355a35232d";

describe("HMAC signing", () => {
  it("matches the shared CRM test vector", () => {
    expect(computeSignature(SECRET, T, BODY)).toBe(V1);
    expect(signatureHeader(SECRET, BODY, T)).toBe(`t=${T},v1=${V1}`);
  });

  it("verifies a valid signature over the raw body (string or Buffer)", () => {
    expect(verifySignature(SECRET, `t=${T},v1=${V1}`, BODY, T)).toEqual({ ok: true });
    expect(verifySignature(SECRET, `t=${T},v1=${V1}`, Buffer.from(BODY), T + 299)).toEqual({ ok: true });
  });

  it("rejects a tampered body, timestamp, signature or wrong secret", () => {
    const tamperedBody = BODY.replace("SENT", "READ");
    expect(verifySignature(SECRET, `t=${T},v1=${V1}`, tamperedBody, T)).toMatchObject({ ok: false });
    expect(verifySignature(SECRET, `t=${T + 1},v1=${V1}`, BODY, T)).toMatchObject({ ok: false });
    expect(verifySignature(SECRET, `t=${T},v1=${V1.replace(/^d/, "e")}`, BODY, T)).toMatchObject({ ok: false });
    expect(verifySignature("whsec_other", `t=${T},v1=${V1}`, BODY, T)).toMatchObject({ ok: false });
  });

  it("rejects a stale or future timestamp beyond 300 s, even with a correct MAC", () => {
    expect(verifySignature(SECRET, `t=${T},v1=${V1}`, BODY, T + 301)).toEqual({
      ok: false,
      reason: "timestamp outside tolerance",
    });
    expect(verifySignature(SECRET, `t=${T},v1=${V1}`, BODY, T - 301)).toMatchObject({ ok: false });
  });

  it("rejects a missing or malformed header", () => {
    expect(verifySignature(SECRET, undefined, BODY, T)).toEqual({ ok: false, reason: "missing signature" });
    for (const header of ["", "garbage", `t=${T}`, `v1=${V1}`, `t=abc,v1=${V1}`, `t=${T},v1=${V1}zz`]) {
      expect(verifySignature(SECRET, header, BODY, T)).toMatchObject({ ok: false });
    }
  });
});
