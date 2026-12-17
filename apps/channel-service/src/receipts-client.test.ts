import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { deliverReceipt, attemptReceipt } from "./receipts-client";
import { verifySignature, SIGNATURE_HEADER } from "./signing";
import { metrics, deadLetter } from "./state";
import type { SimEvent } from "./simulator";

const ev: SimEvent = {
  providerEventId: "evt-1",
  type: "DELIVERED",
  occurredAt: "2026-06-11T00:00:00.000Z",
  final: false,
  delayMs: 0,
};

const resp = (status: number) =>
  ({ ok: status >= 200 && status < 300, status }) as Response;

describe("deliverReceipt — retry / backoff / dead-letter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    metrics.eventsDeliveredOk = 0;
    metrics.eventsRetried = 0;
    metrics.eventsDeadLettered = 0;
    deadLetter.length = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("retries a transient 503 with backoff, then succeeds", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(resp(503))
      .mockResolvedValueOnce(resp(200));
    vi.stubGlobal("fetch", fetchMock);

    const p = deliverReceipt("c1", "SMS", ev);
    await vi.runAllTimersAsync(); // advance through the backoff sleep
    await p;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(metrics.eventsDeliveredOk).toBe(1);
    expect(metrics.eventsRetried).toBe(1);
    expect(deadLetter.length).toBe(0);
  });

  it("dead-letters after exhausting retries on persistent 500", async () => {
    const fetchMock = vi.fn().mockResolvedValue(resp(500));
    vi.stubGlobal("fetch", fetchMock);

    const p = deliverReceipt("c2", "EMAIL", ev);
    await vi.runAllTimersAsync();
    await p;

    expect(fetchMock).toHaveBeenCalledTimes(5); // 1 + 4 retries
    expect(metrics.eventsDeadLettered).toBe(1);
    expect(deadLetter[0].communicationId).toBe("c2");
  });

  it("retries a 401/403 (secret drift, clock skew) instead of dead-lettering it on the first answer", async () => {
    for (const status of [401, 403]) {
      metrics.eventsRetried = 0;
      metrics.eventsDeliveredOk = 0;
      const fetchMock = vi.fn().mockResolvedValueOnce(resp(status)).mockResolvedValueOnce(resp(status)).mockResolvedValueOnce(resp(200));
      vi.stubGlobal("fetch", fetchMock);

      const p = deliverReceipt("c-auth", "SMS", ev);
      await vi.runAllTimersAsync();
      await p;

      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(metrics.eventsRetried).toBe(2);
      expect(metrics.eventsDeliveredOk).toBe(1);
      expect(deadLetter.length).toBe(0);
    }
  });

  it("does NOT retry a permanent 404 — straight to dead-letter", async () => {
    const fetchMock = vi.fn().mockResolvedValue(resp(404));
    vi.stubGlobal("fetch", fetchMock);

    const p = deliverReceipt("c3", "RCS", ev);
    await vi.runAllTimersAsync();
    await p;

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(metrics.eventsRetried).toBe(0);
    expect(metrics.eventsDeadLettered).toBe(1);
  });
});

describe("attemptReceipt — contract + signing", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("POSTs exactly the five receipt fields, HMAC-signed over method + path + the exact bytes sent", async () => {
    const fetchMock = vi.fn().mockResolvedValue(resp(200));
    vi.stubGlobal("fetch", fetchMock);
    const target = { crmReceiptsUrl: "http://crm.test/api/receipts", requestTimeoutMs: 1000, webhookSigningSecret: "whsec_unit" };

    expect(await attemptReceipt(target, "c9", ev)).toEqual({ outcome: "ok" });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://crm.test/api/receipts");
    const body = init.body as string;
    expect(JSON.parse(body)).toEqual({
      communicationId: "c9",
      providerEventId: ev.providerEventId,
      type: ev.type,
      occurredAt: ev.occurredAt,
      final: ev.final,
    });
    const header = (init.headers as Record<string, string>)[SIGNATURE_HEADER];
    expect(verifySignature("whsec_unit", header, { method: "POST", path: "/api/receipts", body })).toEqual({ ok: true });
  });

  it("sends no signature header when no secret is configured (dev mode)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(resp(200));
    vi.stubGlobal("fetch", fetchMock);
    await attemptReceipt({ crmReceiptsUrl: "http://crm.test/api/receipts", requestTimeoutMs: 1000, webhookSigningSecret: undefined }, "c9", ev);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.headers).not.toHaveProperty(SIGNATURE_HEADER);
  });

  it("classifies 5xx/401/403/408/429/network as retryable and other 4xx as permanent", async () => {
    const target = { crmReceiptsUrl: "http://crm.test/api/receipts", requestTimeoutMs: 1000, webhookSigningSecret: undefined };
    const table = [
      [500, "retryable"],
      [401, "retryable"],
      [403, "retryable"],
      [408, "retryable"],
      [429, "retryable"],
      [400, "permanent"],
      [404, "permanent"],
      [409, "permanent"],
    ] as const;
    for (const [status, outcome] of table) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(resp(status)));
      expect(await attemptReceipt(target, "c1", ev)).toMatchObject({ outcome, status });
    }
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED")));
    expect(await attemptReceipt(target, "c1", ev)).toEqual({ outcome: "retryable", error: "ECONNREFUSED" });
  });
});
