import { describe, it, expect, afterEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { POST } from "./route";

const apiToken = randomUUID(); // generated per run: no credential-shaped literal in the repo

function mcpRequest(body: unknown, authorization?: string) {
  return new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(authorization && { authorization }),
    },
    body: JSON.stringify(body),
  });
}

const listTools = { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/mcp", () => {
  it("is disabled (503) when MCP_API_TOKEN is unset, even with a bearer token", async () => {
    vi.stubEnv("MCP_API_TOKEN", "");
    const res = await POST(mcpRequest(listTools, `Bearer ${apiToken}`));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "MCP over HTTP is disabled" });
  });

  it("rejects a missing or wrong token with 401", async () => {
    vi.stubEnv("MCP_API_TOKEN", apiToken);
    expect((await POST(mcpRequest(listTools))).status).toBe(401);
    expect((await POST(mcpRequest(listTools, "Bearer wrong"))).status).toBe(401);
    expect((await POST(mcpRequest(listTools, apiToken))).status).toBe(401); // no "Bearer" scheme
  });

  it("answers tools/list as JSON-RPC with the right token", async () => {
    vi.stubEnv("MCP_API_TOKEN", apiToken);
    const res = await POST(mcpRequest(listTools, `Bearer ${apiToken}`));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    const body = await res.json();
    expect(body).toMatchObject({ jsonrpc: "2.0", id: 1 });
    const names = body.result.tools.map((t: { name: string }) => t.name);
    expect(names).toEqual(
      expect.arrayContaining(["analyse_audience", "get_campaign_learnings", "draft_message", "propose_campaign"])
    );
  });

  it("serves the initialize handshake statelessly (no session id)", async () => {
    vi.stubEnv("MCP_API_TOKEN", apiToken);
    const res = await POST(
      mcpRequest(
        {
          jsonrpc: "2.0",
          id: 0,
          method: "initialize",
          params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } },
        },
        `Bearer ${apiToken}`
      )
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("mcp-session-id")).toBeNull();
    expect((await res.json()).result.serverInfo).toEqual({ name: "loopwise", version: "0.1.0" });
  });
});
