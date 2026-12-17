/**
 * Route-handler plumbing shared by every API route:
 *   - a request id per request (honours an incoming x-request-id), echoed back as a header
 *   - one structured log line per request: method, path, status, latency
 *   - one error envelope everywhere: { error: <human message>, code: <stable machine code>, requestId, issues? }
 *     (`error` stays a string so existing UI code that shows `json.error` keeps working)
 *   - unexpected exceptions become a 500 that never leaks internals; the detail goes to the logs
 */
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { after } from "next/server";
import { logger } from "@/lib/logger";
import { flushTelemetry } from "@/lib/telemetry/tracing";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues?: unknown
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function errorJson(status: number, code: string, message: string, extra: Record<string, unknown> = {}): Response {
  return Response.json({ error: message, code, ...extra }, { status });
}

/** Parse + validate a JSON body, or throw a 400 ApiError with field-level issues. */
export async function parseJson<S extends z.ZodTypeAny>(req: Request, schema: S): Promise<z.infer<S>> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    throw new ApiError(400, "invalid_json", "request body must be valid JSON");
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError(400, "validation_failed", "validation failed", parsed.error.flatten());
  return parsed.data;
}

type Handler<C> = (req: Request, ctx: C & { requestId: string }) => Promise<Response>;

/** Wrap a Next.js route handler with request ids, access logs and the error envelope. */
export function apiRoute<C extends object>(handler: Handler<C>) {
  return async (req: Request, ctx?: C): Promise<Response> => {
    const requestId = req.headers.get("x-request-id") || randomUUID();
    // export this request's spans after the response is sent, so a serverless freeze can't drop them
    try {
      after(flushTelemetry);
    } catch {
      /* not inside a Next.js request (e.g. a unit test calling the handler directly) */
    }
    const startedAt = performance.now();
    const path = new URL(req.url).pathname;
    let res: Response;
    try {
      res = await handler(req, { ...((ctx ?? {}) as C), requestId });
    } catch (e) {
      if (e instanceof ApiError) {
        res = errorJson(e.status, e.code, e.message, { requestId, ...(e.issues !== undefined && { issues: e.issues }) });
      } else {
        logger.error({ err: e, requestId, method: req.method, path }, "unhandled route error");
        res = errorJson(500, "internal", "internal error", { requestId });
      }
    }
    // streaming responses (SSE) have immutable headers in some runtimes; set when we can
    try {
      res.headers.set("x-request-id", requestId);
    } catch {
      /* headers are immutable on this response */
    }
    const ms = Math.round(performance.now() - startedAt);
    const line = { requestId, method: req.method, path, status: res.status, ms };
    if (res.status >= 500) logger.error(line, "request");
    else if (res.status >= 400) logger.warn(line, "request");
    else logger.info(line, "request");
    return res;
  };
}
