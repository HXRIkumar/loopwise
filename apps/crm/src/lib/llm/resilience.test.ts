/**
 * Model-provider failure handling. Found live: when the OpenAI account ran out of credits, the
 * adapter retried the 429 three times and the agent told the marketer it was "rate-limited".
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { classifyHttpError, LLMError } from "./errors";
import { withCircuitBreaker } from "./circuit";
import { OpenAIProvider } from "./openai";
import type { LLMProvider, LLMTurn } from "./types";

const QUOTA_BODY = JSON.stringify({ error: { message: "You have no credits remaining.", type: "insufficient_quota", code: "credit_balance_exhausted" } });
const RATE_BODY = JSON.stringify({ error: { message: "Rate limit reached for requests", type: "requests", code: "rate_limit_exceeded" } });
const OK_BODY = JSON.stringify({ model: "gpt-4.1-mini", choices: [{ message: { content: "ok" } }], usage: { prompt_tokens: 3, completion_tokens: 1 } });
const input = { system: "s", messages: [{ role: "user" as const, content: "hi" }], tools: [] };

afterEach(() => vi.unstubAllGlobals());

describe("classifyHttpError", () => {
  it("tells quota exhaustion apart from rate limiting, though both are 429s", () => {
    expect(classifyHttpError(429, QUOTA_BODY)).toBe("quota_exhausted");
    expect(classifyHttpError(429, RATE_BODY)).toBe("rate_limited");
    expect(classifyHttpError(401, '{"error":{"code":"invalid_api_key"}}')).toBe("auth");
    expect(classifyHttpError(503, "upstream")).toBe("unavailable");
    expect(classifyHttpError(400, '{"error":{"message":"bad"}}')).toBe("bad_request");
  });
});

describe("OpenAI adapter", () => {
  it("does NOT retry when the account is out of credits", async () => {
    const fetchMock = vi.fn(async () => new Response(QUOTA_BODY, { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);
    const p = new OpenAIProvider({ apiKey: "k" });
    await expect(p.runTurn(input)).rejects.toMatchObject({ name: "LLMError", kind: "quota_exhausted" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("still retries a genuine rate limit, then succeeds", async () => {
    let n = 0;
    const fetchMock = vi.fn(async () =>
      ++n === 1 ? new Response(RATE_BODY, { status: 429, headers: { "retry-after": "0.01" } }) : new Response(OK_BODY, { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);
    const turn = await new OpenAIProvider({ apiKey: "k" }).runTurn(input);
    expect(turn.text).toBe("ok");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("circuit breaker", () => {
  function failing(err: () => Error): LLMProvider & { calls: number } {
    const p = {
      name: "mock",
      calls: 0,
      async runTurn(): Promise<LLMTurn> {
        p.calls++;
        throw err();
      },
    };
    return p;
  }

  it("opens on quota exhaustion and fails fast without calling the provider", async () => {
    let t = 1_000;
    const inner = failing(() => new LLMError("quota_exhausted", "no credits", 429));
    const b = withCircuitBreaker(inner, { hardCooldownMs: 60_000, now: () => t });
    await expect(b.runTurn(input)).rejects.toMatchObject({ kind: "quota_exhausted" });
    await expect(b.runTurn(input)).rejects.toMatchObject({ kind: "quota_exhausted" });
    expect(inner.calls).toBe(1); // the second call never left the process
    expect(b.circuit()).toMatchObject({ open: true, kind: "quota_exhausted" });

    t += 60_001; // cooldown over → the next call probes the provider again
    await expect(b.runTurn(input)).rejects.toThrow();
    expect(inner.calls).toBe(2);
  });

  it("opens briefly after repeated outages, and a success resets the count", async () => {
    let t = 0;
    let fail = true;
    const inner = {
      name: "mock",
      calls: 0,
      async runTurn(): Promise<LLMTurn> {
        inner.calls++;
        if (fail) throw new LLMError("unavailable", "503");
        return { text: "ok", toolCalls: [], stop: "end" };
      },
    };
    const b = withCircuitBreaker(inner, { failureThreshold: 3, softCooldownMs: 10_000, now: () => t });
    for (let i = 0; i < 3; i++) await expect(b.runTurn(input)).rejects.toThrow();
    expect(b.circuit().open).toBe(true);
    await expect(b.runTurn(input)).rejects.toThrow(/circuit open/);
    expect(inner.calls).toBe(3);

    t += 10_001;
    fail = false;
    await expect(b.runTurn(input)).resolves.toMatchObject({ text: "ok" });
    expect(b.circuit().open).toBe(false);
  });

  it("doesn't open on a transient rate limit", async () => {
    const inner = failing(() => new LLMError("rate_limited", "429"));
    const b = withCircuitBreaker(inner);
    await expect(b.runTurn(input)).rejects.toThrow();
    expect(b.circuit().open).toBe(false);
  });
});
