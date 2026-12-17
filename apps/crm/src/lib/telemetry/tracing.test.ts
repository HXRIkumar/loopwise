/**
 * Proves the trace shape a backend (Langfuse, Phoenix, Jaeger…) receives for one agent run:
 * a root `invoke_agent` span with one child per model call and per tool call, carrying GenAI
 * semantic-convention attributes (tokens) plus cost.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { trace } from "@opentelemetry/api";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import { InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { runAgentLoop } from "@/lib/agent/loop";
import { withTelemetry, type LLMProvider, type LLMTurn } from "@/lib/llm";
import { SpanStatusCode } from "@opentelemetry/api";
import { executeTool } from "@/lib/agent/execute-tool";
import { maskPII } from "./tracing";
import type { Tool } from "@/lib/agent/tools";

const exporter = new InMemorySpanExporter();
const provider = new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] });

beforeAll(() => {
  provider.register();
});
afterAll(async () => {
  await provider.shutdown();
  trace.disable();
});
beforeEach(() => exporter.reset());

function scripted(turns: LLMTurn[]): LLMProvider {
  return { name: "openai", model: "gpt-4.1-mini", runTurn: async () => turns.shift()! };
}

const spec = (name: string) => ({ name, description: name, inputSchema: { type: "object", properties: {} } });
const tools: Record<string, Tool> = {
  analyse_audience: { readOnly: true, spec: spec("analyse_audience"), run: async () => ({ count: 42 }) },
};

describe("agent tracing", () => {
  it("emits invoke_agent → chat + execute_tool spans with tokens and cost", async () => {
    const llm = withTelemetry(
      scripted([
        {
          text: null,
          toolCalls: [{ id: "c1", name: "analyse_audience", args: {} }],
          stop: "tool_use",
          model: "gpt-4.1-mini-2025-04-14",
          usage: { inputTokens: 1000, outputTokens: 50 },
        },
        {
          text: "Done.",
          toolCalls: [],
          stop: "end",
          model: "gpt-4.1-mini-2025-04-14",
          usage: { inputTokens: 1200, outputTokens: 80, cachedInputTokens: 1000 },
        },
      ])
    );

    const result = await runAgentLoop({
      provider: llm,
      tools,
      system: "sys",
      messages: [{ role: "user", content: "size dormant customers" }],
      ctx: { userId: "u1", requestId: "r1" },
    });

    const spans = exporter.getFinishedSpans();
    const root = spans.find((s) => s.name === "invoke_agent Loop")!;
    const chats = spans.filter((s) => s.name.startsWith("chat "));
    const tool = spans.find((s) => s.name === "execute_tool analyse_audience")!;

    expect(root).toBeDefined();
    expect(chats).toHaveLength(2);
    expect(tool).toBeDefined();

    // every child belongs to the root span's trace
    for (const child of [...chats, tool]) {
      expect(child.spanContext().traceId).toBe(root.spanContext().traceId);
      expect(child.parentSpanContext?.spanId).toBe(root.spanContext().spanId);
    }

    expect(chats[0].attributes["gen_ai.usage.input_tokens"]).toBe(1000);
    expect(chats[0].attributes["gen_ai.request.model"]).toBe("gpt-4.1-mini");
    expect(chats[0].attributes["langfuse.observation.type"]).toBe("generation");
    expect(tool.attributes["gen_ai.tool.name"]).toBe("analyse_audience");
    expect(root.attributes["gen_ai.usage.input_tokens"]).toBe(2200);

    // run metrics add up across turns, and the trace id is captured for deep links
    const m = result.metrics!;
    expect(m.llmCalls).toBe(2);
    expect(m.toolCalls).toBe(1);
    expect(m.inputTokens).toBe(2200);
    expect(m.outputTokens).toBe(130);
    expect(m.cachedInputTokens).toBe(1000);
    // 1200 uncached in × $0.40 + 1000 cached × $0.10 + 130 out × $1.60, per 1M
    expect(m.costUsd).toBeCloseTo((1200 * 0.4 + 1000 * 0.1 + 130 * 1.6) / 1e6, 12);
    expect(m.traceId).toBe(root.spanContext().traceId);
  });

  it("does not attach message content unless explicitly enabled (PII)", async () => {
    const llm = withTelemetry(scripted([{ text: "Hi Priya, +91 98765 43210", toolCalls: [], stop: "end" }]));
    await runAgentLoop({ provider: llm, tools, system: "sys", messages: [{ role: "user", content: "hello" }] });
    for (const s of exporter.getFinishedSpans()) {
      expect(JSON.stringify(s.attributes)).not.toContain("98765");
    }
  });

  it("a failed tool call stays ERROR (OK must not overwrite it)", async () => {
    await executeTool(tools, "no_such_tool", {}, { userId: null });
    const span = exporter.getFinishedSpans().find((s) => s.name === "execute_tool no_such_tool")!;
    expect(span.status.code).toBe(SpanStatusCode.ERROR);
    await executeTool(tools, "analyse_audience", {}, { userId: null });
    const ok = exporter.getFinishedSpans().find((s) => s.name === "execute_tool analyse_audience")!;
    expect(ok.status.code).toBe(SpanStatusCode.OK);
  });
});

describe("maskPII", () => {
  it("masks emails and Indian mobile numbers in every common format", () => {
    expect(maskPII("priya.s@example.com, +919876543210, +91 98765 43210, 98765-43210")).toBe("[email], [phone], [phone], [phone]");
  });
  it("leaves dates, amounts and ids alone", () => {
    const s = "2026-12-18T10:00:00Z ₹14,800 order 1234567890123 cmxs3aoz10001uvns6o4y8ri0";
    expect(maskPII(s)).toBe(s);
  });
});
