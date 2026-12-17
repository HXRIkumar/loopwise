/**
 * Idempotency keys for mutating endpoints (Stripe-style). A client that sends
 * `Idempotency-Key: <uuid>` can retry a POST safely: the first request runs, every retry with the
 * same key gets the stored response back (with `idempotent-replayed: true`) instead of acting twice.
 *
 *   - same key, different body        → 422 (a key identifies ONE request)
 *   - same key while the first is still running → 409 with Retry-After
 *   - 5xx responses are not stored, so a failed attempt can be retried with the same key
 *   - keys expire after 24 h; a request still "in progress" after 2 min is treated as abandoned
 *     (the function was killed) and the key can be used again
 *   - keys are scoped per user, so two users can't collide on (or replay) each other's keys
 *
 * The (scope, key) primary key is the lock: two concurrent requests race on the INSERT and exactly
 * one wins. Without the header, requests run normally (the header is opt-in).
 */
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { errorJson } from "./api";
import { getSession } from "@/lib/session";

export const IDEMPOTENCY_HEADER = "idempotency-key";
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
export const IN_PROGRESS_TIMEOUT_MS = 2 * 60 * 1000;

/** The signed-in user, or "anon" outside a Next.js request (tests, service callers). */
async function callerId(): Promise<string> {
  try {
    return (await getSession())?.userId ?? "anon";
  } catch {
    return "anon";
  }
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export async function withIdempotency(
  req: Request,
  scope: string,
  run: (req: Request) => Promise<Response>
): Promise<Response> {
  const key = req.headers.get(IDEMPOTENCY_HEADER);
  if (!key) return run(req);
  if (key.length > 255) return errorJson(400, "invalid_idempotency_key", "Idempotency-Key must be at most 255 characters");

  scope = `${await callerId()} ${scope}`;
  const body = await req.text();
  const requestHash = sha256(`${req.method} ${scope}\n${body}`);
  // the handler still needs to read the body, so hand it a fresh request
  const replayable = new Request(req.url, { method: req.method, headers: req.headers, body: body || undefined });

  const existing = await prisma.idempotencyKey.findUnique({ where: { scope_key: { scope, key } } });
  const abandoned = existing && !existing.completedAt && Date.now() - existing.createdAt.getTime() > IN_PROGRESS_TIMEOUT_MS;
  if (existing && (abandoned || Date.now() - existing.createdAt.getTime() > IDEMPOTENCY_TTL_MS)) {
    await prisma.idempotencyKey.deleteMany({ where: { scope, key, createdAt: existing.createdAt } });
  } else if (existing) {
    return replay(existing, requestHash);
  }

  // opportunistic sweep so stored responses (which can contain PII) don't outlive the TTL
  if (Math.random() < 0.02) {
    void prisma.idempotencyKey.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - IDEMPOTENCY_TTL_MS) } } }).catch(() => {});
  }

  try {
    await prisma.idempotencyKey.create({ data: { scope, key, requestHash } });
  } catch (e) {
    // lost the race to a concurrent request with the same key
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const winner = await prisma.idempotencyKey.findUnique({ where: { scope_key: { scope, key } } });
      if (winner) return replay(winner, requestHash);
    }
    throw e;
  }

  let res: Response;
  try {
    res = await run(replayable);
  } catch (e) {
    await prisma.idempotencyKey.delete({ where: { scope_key: { scope, key } } }).catch(() => {});
    throw e;
  }

  if (res.status >= 500) {
    await prisma.idempotencyKey.delete({ where: { scope_key: { scope, key } } }).catch(() => {});
    return res;
  }
  const responseBody = await res.clone().text();
  await prisma.idempotencyKey.update({
    where: { scope_key: { scope, key } },
    data: { status: res.status, responseBody, completedAt: new Date() },
  });
  return res;
}

function replay(
  row: { requestHash: string; status: number | null; responseBody: string | null; completedAt: Date | null },
  requestHash: string
): Response {
  if (row.requestHash !== requestHash) {
    return errorJson(422, "idempotency_key_reused", "this Idempotency-Key was already used with a different request");
  }
  if (!row.completedAt || row.status === null) {
    return new Response(JSON.stringify({ error: "a request with this Idempotency-Key is still in progress", code: "request_in_progress" }), {
      status: 409,
      headers: { "content-type": "application/json", "retry-after": "1" },
    });
  }
  return new Response(row.responseBody ?? "", {
    status: row.status,
    headers: { "content-type": "application/json", "idempotent-replayed": "true" },
  });
}
