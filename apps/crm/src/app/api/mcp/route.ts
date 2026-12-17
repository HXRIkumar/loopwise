import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMcpServer } from "@/mcp/server";
import { resolveMcpContext } from "@/mcp/context";
import { apiRoute } from "@/lib/http/api";

// Remote MCP endpoint (Streamable HTTP, stateless): every POST gets a fresh server + transport, so it
// runs on serverless hosts with no session store. Replies are plain JSON (enableJsonResponse) since
// no tool streams progress. GET/DELETE (standalone SSE stream / session teardown) have no meaning
// without sessions; Next.js answers them 405 because only POST is exported.
//
// Auth: `Authorization: Bearer <MCP_API_TOKEN>`. With MCP_API_TOKEN unset the endpoint is OFF (503),
// never open by default. MCP_USER_ID (a User.id) owns the campaigns proposed through it.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

/** Constant-time compare; hashing first gives equal-length inputs, so the length isn't leaked either. */
function bearerMatches(header: string | null, token: string): boolean {
  const presented = header?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!presented) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(presented), digest(token));
}

async function handlePOST(req: Request) {
  const token = process.env.MCP_API_TOKEN;
  if (!token) return json(503, { error: "MCP over HTTP is disabled" });
  if (!bearerMatches(req.headers.get("authorization"), token)) {
    return json(401, { error: "unauthorized" }, { "www-authenticate": 'Bearer realm="loopwise-mcp"' });
  }

  // MCP_USER_ID's role scopes the data, exactly as a session does in the app
  const ctx = await resolveMcpContext(req.headers.get("x-request-id") ?? randomUUID());
  const server = createMcpServer({ ctx });
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    // In JSON mode this resolves once every response for the request is ready.
    return await transport.handleRequest(req);
  } finally {
    await server.close();
  }
}

export const POST = apiRoute(handlePOST);
