import { describe, it, expect, afterEach, vi } from "vitest";
import { checkSignedRequest, computeSignature, signatureHeader, signedJsonHeaders, verifySignature, SIGNATURE_HEADER } from "./signing";

// The shared test vector — the channel service's signing.test.ts asserts the same v1 for these inputs.
const VECTOR = {
  secret: "whsec_test_vector",
  t: 1700000000,
  req: { method: "POST", path: "/api/receipts", body: '{"communicationId":"c1","type":"SENT"}' },
  v1: "546ac8694943266c531e02c451385d97553fa99d19a4b8d3b5bdad6170cea100",
};

describe("request signing (contract shared with the channel service)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("matches the shared test vector over <t>.<METHOD>.<path>.<body>", () => {
    expect(computeSignature(VECTOR.secret, VECTOR.t, VECTOR.req)).toBe(VECTOR.v1);
    expect(signatureHeader(VECTOR.secret, VECTOR.req, VECTOR.t)).toBe(`t=${VECTOR.t},v1=${VECTOR.v1}`);
  });

  it("accepts its own signature and rejects tampering, staleness and garbage", () => {
    const req = { method: "POST", path: "/api/x", body: '{"a":1}' };
    const now = 1_800_000_000;
    const header = signatureHeader("s", req, now);
    expect(verifySignature("s", header, req, now)).toEqual({ ok: true });
    expect(verifySignature("s", header, { ...req, body: '{"a":2}' }, now)).toMatchObject({ ok: false, reason: "signature mismatch" });
    expect(verifySignature("other", header, req, now)).toMatchObject({ ok: false });
    expect(verifySignature("s", header, req, now + 301)).toMatchObject({ ok: false, reason: "timestamp outside tolerance" });
    expect(verifySignature("s", "t=abc,v1=zz", req, now)).toMatchObject({ ok: false, reason: "malformed signature" });
    expect(verifySignature("s", null, req, now)).toMatchObject({ ok: false, reason: "missing signature" });
  });

  it("binds the signature to method and path: the same body can't be replayed on another endpoint", () => {
    const req = { method: "POST", path: "/api/receipts", body: "{}" };
    const header = signatureHeader("s", req, 1_800_000_000);
    expect(verifySignature("s", header, { ...req, path: "/api/stress" }, 1_800_000_000)).toMatchObject({ ok: false, reason: "signature mismatch" });
    expect(verifySignature("s", header, { ...req, method: "PUT" }, 1_800_000_000)).toMatchObject({ ok: false, reason: "signature mismatch" });
  });

  it("signedJsonHeaders signs POST + the URL's pathname (no query, no origin)", () => {
    const headers = signedJsonHeaders("https://channel.example.com/send/batch?x=1", '{"sends":[]}', "s");
    const ok = verifySignature("s", headers[SIGNATURE_HEADER], { method: "POST", path: "/send/batch", body: '{"sends":[]}' });
    expect(ok).toEqual({ ok: true });
    expect(signedJsonHeaders("https://channel.example.com/send/batch", "{}", undefined)).not.toHaveProperty(SIGNATURE_HEADER);
  });

  it("checkSignedRequest: 401 without a valid signature, pass-through with one, open in dev mode", async () => {
    const body = '{"x":1}';
    const unsigned = new Request("http://crm/api/receipts", { method: "POST", body });
    expect(checkSignedRequest(unsigned, body, "s")?.status).toBe(401);

    const signed = new Request("http://crm/api/receipts", {
      method: "POST",
      body,
      headers: { [SIGNATURE_HEADER]: signatureHeader("s", { method: "POST", path: "/api/receipts", body }) },
    });
    expect(checkSignedRequest(signed, body, "s")).toBeNull();
    expect(checkSignedRequest(unsigned, body, undefined)).toBeNull();

    // a valid signature for /api/receipts does not open /api/stress
    const moved = new Request("http://crm/api/stress", { method: "POST", body, headers: { [SIGNATURE_HEADER]: signed.headers.get(SIGNATURE_HEADER)! } });
    expect(checkSignedRequest(moved, body, "s")?.status).toBe(401);
  });

  it("checkSignedRequest fails closed in production when the secret is missing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const body = '{"x":1}';
    const res = checkSignedRequest(new Request("http://crm/api/receipts", { method: "POST", body }), body, undefined);
    expect(res?.status).toBe(503);
    expect(await res!.json()).toEqual({ error: { code: "signing_not_configured", message: "service request signing is not configured" } });
  });
});
