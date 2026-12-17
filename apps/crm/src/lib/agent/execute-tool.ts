/**
 * The ONE place a tool call is executed — used by the agent loop and the MCP server alike, so both
 * get identical validation, timeouts, tracing and error handling.
 *
 * Error policy (what the model sees):
 *   - unknown tool     → the list of real tools, so it can recover
 *   - invalid args     → the Zod field errors, so it can fix the call
 *   - anything else    → a generic "internal error, don't guess" message. The real error (which can
 *                        contain SQL, hostnames or stack frames) goes to the logs and the span only.
 */
import { SpanStatusCode } from "@opentelemetry/api";
import { logger } from "@/lib/logger";
import { captureContent, cleanAttrs, inSpan, toAttr } from "@/lib/telemetry/tracing";
import { ToolInputError, type Tool, type ToolContext } from "./tools";

export const TOOL_TIMEOUT_MS = Number(process.env.TOOL_TIMEOUT_MS ?? 15_000);

export type ToolErrorKind = "unknown_tool" | "invalid_arguments" | "timeout" | "internal";

export type ToolExecution = {
  ok: boolean;
  result: unknown;
  ms: number;
  errorKind?: ToolErrorKind;
};

class ToolTimeoutError extends Error {
  constructor(name: string, ms: number) {
    super(`${name} timed out after ${ms}ms`);
    this.name = "ToolTimeoutError";
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, name: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ToolTimeoutError(name, ms)), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

export async function executeTool(
  tools: Record<string, Tool>,
  name: string,
  args: Record<string, unknown>,
  ctx: ToolContext,
  opts: { callId?: string; timeoutMs?: number } = {}
): Promise<ToolExecution> {
  const attrs = cleanAttrs({
    "gen_ai.operation.name": "execute_tool",
    "gen_ai.tool.name": name,
    "gen_ai.tool.call.id": opts.callId,
    "langfuse.observation.type": "tool",
    "langfuse.observation.input": captureContent() ? toAttr(args) : undefined,
    "loopwise.request_id": ctx.requestId,
  });

  return inSpan(`execute_tool ${name}`, attrs, async (span) => {
    const startedAt = performance.now();
    const elapsed = () => Math.round(performance.now() - startedAt);
    const fail = (errorKind: ToolErrorKind, result: unknown, detail: string): ToolExecution => {
      span.setAttributes({ "loopwise.tool.error_kind": errorKind });
      span.setStatus({ code: SpanStatusCode.ERROR, message: detail.slice(0, 500) });
      return { ok: false, result, ms: elapsed(), errorKind };
    };

    const tool = tools[name];
    if (!tool) {
      return fail(
        "unknown_tool",
        { error: "unknown_tool", message: `No tool named "${name}". Available tools: ${Object.keys(tools).join(", ")}.` },
        `unknown tool ${name}`
      );
    }

    try {
      const result = await withTimeout(tool.run(args, ctx), opts.timeoutMs ?? TOOL_TIMEOUT_MS, name);
      if (captureContent()) span.setAttribute("langfuse.observation.output", toAttr(result));
      return { ok: true, result, ms: elapsed() };
    } catch (e) {
      if (e instanceof ToolInputError) {
        return fail(
          "invalid_arguments",
          { error: "invalid_arguments", message: "Fix these fields and call the tool again.", issues: e.issues },
          e.message
        );
      }
      const err = e instanceof Error ? e : new Error(String(e));
      span.recordException(err);
      logger.error({ err, tool: name, requestId: ctx.requestId }, "tool failed");
      if (err instanceof ToolTimeoutError) {
        return fail(
          "timeout",
          { error: "timeout", message: `The ${name} tool took too long. Don't guess its result; say the data is temporarily unavailable.` },
          err.message
        );
      }
      return fail(
        "internal",
        { error: "tool_failed", message: `The ${name} tool failed with an internal error. Don't guess its result; say the data is temporarily unavailable.` },
        err.message
      );
    }
  });
}
