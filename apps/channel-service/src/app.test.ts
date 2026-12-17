import { describe, it, expect, beforeAll, afterAll } from "vitest";
import type { AddressInfo } from "net";
import type { Server } from "http";
import { createApp } from "./app";
import { parseConfig } from "./config";
import { signatureHeader, SIGNATURE_HEADER } from "./signing";
import type { BatchJob, QueueDriver } from "./queue";

const SECRET = "whsec_app_test";

/** Records what the HTTP layer hands the queue; no workers. */
class FakeDriver implements QueueDriver {
  readonly kind = "memory" as const;
  batches: BatchJob[] = [];
  statsFails = false;
  replays = 0;
  async enqueue(batches: BatchJob[]) {
    this.batches.push(...batches);
  }
  async stats() {
    if (this.statsFails) throw new Error("stats read failed");
    const queued = this.batches.reduce((n, b) => n + b.sends.length, 0);
    return { queued, queuedBatches: this.batches.length, deadLetterSize: 0 };
  }
  async deadLetters() {
    return { count: 0, items: [] };
  }
  async replayDeadLetters() {
    this.replays++;
    return { replayed: 3 };
  }
  async ready() {
    return true;
  }
  async stop() {}
}

const sends = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ communicationId: `c${i}`, recipient: `r${i}`, message: "m", channel: "SMS" }));

async function serve(env: Record<string, string>) {
  const driver = new FakeDriver();
  const lifecycle = { draining: false };
  const server: Server = createApp({ config: parseConfig(env), driver, lifecycle }).listen(0);
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { driver, lifecycle, server, base };
}

const post = (url: string, body: string, headers: Record<string, string> = {}) =>
  fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body });

/** A valid signature header for POST <path> with this exact body. */
const sign = (path: string, body: string, t?: number) => ({ [SIGNATURE_HEADER]: signatureHeader(SECRET, { method: "POST", path, body }, t) });

describe("HTTP surface with WEBHOOK_SIGNING_SECRET set", () => {
  let ctx: Awaited<ReturnType<typeof serve>>;
  beforeAll(async () => {
    ctx = await serve({ WEBHOOK_SIGNING_SECRET: SECRET, BATCH_SIZE: "2" });
  });
  afterAll(() => ctx.server.close());

  it("accepts a signed /send/batch, chunks by BATCH_SIZE and keeps the 202 contract", async () => {
    ctx.driver.batches = [];
    const body = JSON.stringify({ sends: sends(5) });
    const res = await post(`${ctx.base}/send/batch`, body, sign("/send/batch", body));
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ accepted: 5, queued: 5, queuedBatches: 3 });
    expect(ctx.driver.batches.map((b) => b.sends.length)).toEqual([2, 2, 1]);
  });

  it("verifies against the raw bytes, not a re-serialized body", async () => {
    const body = `{ "sends" : ${JSON.stringify(sends(1), null, 2)} }`; // whitespace JSON.stringify would drop
    const res = await post(`${ctx.base}/send/batch`, body, sign("/send/batch", body));
    expect(res.status).toBe(202);
  });

  it("returns 401 for a missing, tampered or stale signature on every mutating endpoint", async () => {
    const body = JSON.stringify({ sends: sends(1) });
    for (const path of ["/send", "/send/batch", "/stress", "/dead-letter/replay"]) {
      const stale = sign(path, body, Math.floor(Date.now() / 1000) - 301);
      expect((await post(`${ctx.base}${path}`, body)).status).toBe(401);
      expect((await post(`${ctx.base}${path}`, body, stale)).status).toBe(401);
    }
    const tampered = await post(`${ctx.base}/send/batch`, body.replace("SMS", "RCS"), sign("/send/batch", body));
    expect(tampered.status).toBe(401);
  });

  it("binds the signature to the path: a body signed for /send is refused on /send/batch", async () => {
    const body = JSON.stringify({ sends: sends(1) });
    expect((await post(`${ctx.base}/send/batch`, body, sign("/send", body))).status).toBe(401);
    expect((await post(`${ctx.base}/send/batch`, body, sign("/send/batch", body))).status).toBe(202);
  });

  it("still 202s when the post-enqueue queue-depth read fails (the work IS accepted; a 5xx would invite a retry)", async () => {
    ctx.driver.statsFails = true;
    try {
      const body = JSON.stringify({ sends: sends(2) });
      const before = ctx.driver.batches.length;
      const res = await post(`${ctx.base}/send/batch`, body, sign("/send/batch", body));
      expect(res.status).toBe(202);
      expect(await res.json()).toEqual({ accepted: 2 });
      expect(ctx.driver.batches.length).toBe(before + 1);
    } finally {
      ctx.driver.statsFails = false;
    }
  });

  it("POST /dead-letter/replay (signed) replays the dead-letter queue and reports the count", async () => {
    const res = await post(`${ctx.base}/dead-letter/replay`, "{}", sign("/dead-letter/replay", "{}"));
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ replayed: 3 });
    expect(ctx.driver.replays).toBe(1);
  });

  it("echoes x-request-id, or generates one", async () => {
    const given = await fetch(`${ctx.base}/health`, { headers: { "x-request-id": "req-123" } });
    expect(given.headers.get("x-request-id")).toBe("req-123");
    const generated = await fetch(`${ctx.base}/health`);
    expect(generated.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("reports the queue driver on /health and readiness on /ready; refuses work while draining", async () => {
    const health = await (await fetch(`${ctx.base}/health`)).json();
    expect(health).toMatchObject({ status: "ok", queueDriver: "memory", deadLetterSize: 0 });
    expect((await fetch(`${ctx.base}/ready`)).status).toBe(200);

    ctx.lifecycle.draining = true;
    const body = JSON.stringify({ sends: sends(1) });
    expect((await post(`${ctx.base}/send/batch`, body, sign("/send/batch", body))).status).toBe(503);
    expect((await fetch(`${ctx.base}/ready`)).status).toBe(503);
    ctx.lifecycle.draining = false;
  });
});

describe("HTTP surface without a secret (dev mode)", () => {
  it("accepts unsigned requests", async () => {
    const { server, base } = await serve({});
    try {
      const res = await post(`${base}/send`, JSON.stringify(sends(1)[0]));
      expect(res.status).toBe(202);
      expect(await res.json()).toEqual({ accepted: true, queued: 1, queuedBatches: 1 });
    } finally {
      server.close();
    }
  });
});
