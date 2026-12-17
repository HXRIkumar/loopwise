import { describe, it, expect } from "vitest";
import { checkSignedRequest, computeSignature, signatureHeader, verifySignature, SIGNATURE_HEADER } from "./signing";

describe("request signing (contract shared with the channel service)", () => {
  it("matches the shared test vector", () => {
    expect(computeSignature("whsec_test_vector", 1700000000, '{"communicationId":"c1","type":"SENT"}')).toBe(
      "d3b320d3c2476371d9b7365ef2df66790a6b3e14925ac16af952f6355a35232d"
    );
  });

  it("accepts its own signature and rejects tampering, staleness and garbage", () => {
    const body = '{"a":1}';
    const now = 1_800_000_000;
    const header = signatureHeader("s", body, now);
    expect(verifySignature("s", header, body, now)).toEqual({ ok: true });
    expect(verifySignature("s", header, '{"a":2}', now)).toMatchObject({ ok: false, reason: "signature mismatch" });
    expect(verifySignature("other", header, body, now)).toMatchObject({ ok: false });
    expect(verifySignature("s", header, body, now + 301)).toMatchObject({ ok: false, reason: "timestamp outside tolerance" });
    expect(verifySignature("s", "t=abc,v1=zz", body, now)).toMatchObject({ ok: false, reason: "malformed signature" });
    expect(verifySignature("s", null, body, now)).toMatchObject({ ok: false, reason: "missing signature" });
  });

  it("checkSignedRequest: 401 without a valid signature, pass-through with one, open in dev mode", async () => {
    const body = '{"x":1}';
    const unsigned = new Request("http://crm/api/receipts", { method: "POST", body });
    expect(checkSignedRequest(unsigned, body, "s")?.status).toBe(401);

    const signed = new Request("http://crm/api/receipts", {
      method: "POST",
      body,
      headers: { [SIGNATURE_HEADER]: signatureHeader("s", body) },
    });
    expect(checkSignedRequest(signed, body, "s")).toBeNull();
    expect(checkSignedRequest(unsigned, body, undefined)).toBeNull();
  });
});
