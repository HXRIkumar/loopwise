/**
 * The Langfuse path end to end, without a Langfuse account: LANGFUSE_BASE_URL points at a local
 * HTTP server that records what arrives. Checks that spans made with the app's own helpers are
 * exported to Langfuse's OTLP ingestion endpoint, with the project's keys as basic auth, and with
 * customer contact details masked before they leave the process.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import { gunzipSync } from "node:zlib";
import type { AddressInfo } from "node:net";

type Hit = { path: string; auth: string | undefined; body: Buffer };
const hits: Hit[] = [];
const server = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    hits.push({ path: req.url ?? "", auth: req.headers.authorization, body: Buffer.concat(chunks) });
    res.writeHead(200, { "content-type": "application/json" }).end("{}");
  });
});

describe("Langfuse export", () => {
  beforeAll(async () => {
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    process.env.LANGFUSE_PUBLIC_KEY = "pk-lf-test";
    process.env.LANGFUSE_SECRET_KEY = "sk-lf-test";
    process.env.LANGFUSE_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    process.env.OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT = "true"; // capture text, so masking is exercised
    delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it("sends spans to Langfuse's OTLP endpoint with the project keys, contact details masked", async () => {
    const { registerTelemetry } = await import("./register");
    const { inSpan, flushTelemetry } = await import("./tracing");
    expect(registerTelemetry()).toContain("langfuse");

    await inSpan(
      "chat gpt-4.1-mini",
      {
        "gen_ai.operation.name": "chat",
        "gen_ai.usage.input_tokens": 2045,
        "gen_ai.usage.output_tokens": 20,
        "langfuse.observation.input": "Call Priya at +91 98765 43210 or priya@example.com",
      },
      async () => "ok"
    );
    await flushTelemetry();

    const hit = hits.find((h) => h.path.includes("/api/public/otel"));
    expect(hit, `paths seen: ${hits.map((h) => h.path).join(", ")}`).toBeDefined();
    expect(hit!.auth).toBe(`Basic ${Buffer.from("pk-lf-test:sk-lf-test").toString("base64")}`);
    const raw = hit!.body;
    const body = (raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw).toString("latin1"); // OTLP is gzipped
    expect(body).toContain("chat gpt-4.1-mini");
    expect(body).toContain("Call Priya at"); // the text was exported…
    expect(body).not.toContain("98765"); // …with the contact details masked
    expect(body).not.toContain("priya@example.com");
  });
});
