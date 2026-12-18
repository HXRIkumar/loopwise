import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { z } from "zod";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { validate, type Tool } from "@/lib/agent/tools";
import { createMcpServer } from "./server";

// A fake registry: no DB. One read-only tool that validates its input, one writer.
const tools: Record<string, Tool> = {
  size_audience: {
    readOnly: true,
    spec: {
      name: "size_audience",
      description: "count customers",
      inputSchema: { type: "object", properties: { minLtv: { type: "number" } }, required: ["minLtv"] },
    },
    run: async (args) => {
      const { minLtv } = validate(z.object({ minLtv: z.number().int().min(0) }), args);
      return { count: 42, minLtv, at: new Date("2026-12-18T00:00:00Z") };
    },
  },
  make_proposal: {
    readOnly: false,
    spec: { name: "make_proposal", description: "persist a proposal", inputSchema: { type: "object", properties: {} } },
    run: async (_args, ctx) => ({ status: "PROPOSED", ownerId: ctx.userId }),
  },
};

let client: Client;

beforeEach(async () => {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await createMcpServer({ ctx: { userId: "user_1" }, tools }).connect(serverTransport);
  client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(clientTransport);
});

afterEach(async () => {
  await client.close();
});

describe("MCP server", () => {
  it("identifies itself and explains the human-in-the-loop model", () => {
    expect(client.getServerVersion()).toMatchObject({ name: "loopwise", version: "0.1.0" });
    expect(client.getInstructions()).toMatch(/PROPOSED/);
  });

  it("lists every registry tool with its JSON Schema verbatim and side-effect annotations", async () => {
    const { tools: listed } = await client.listTools();
    expect(listed.map((t) => t.name)).toEqual(["size_audience", "make_proposal"]);

    const size = listed.find((t) => t.name === "size_audience")!;
    expect(size.inputSchema).toEqual(tools.size_audience.spec.inputSchema);
    expect(size.annotations).toEqual({
      title: "Size audience",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });

    const propose = listed.find((t) => t.name === "make_proposal")!;
    expect(propose.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false, idempotentHint: false });
  });

  it("returns a successful call as JSON text plus structuredContent", async () => {
    const r = await client.callTool({ name: "size_audience", arguments: { minLtv: 5000 } });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toEqual({ count: 42, minLtv: 5000, at: "2026-12-18T00:00:00.000Z" });
    const [content] = r.content as { type: string; text: string }[];
    expect(content.type).toBe("text");
    expect(JSON.parse(content.text)).toEqual(r.structuredContent);
  });

  it("passes the caller context through, so the caller owns what a tool creates", async () => {
    const r = await client.callTool({ name: "make_proposal", arguments: {} });
    expect(r.structuredContent).toEqual({ status: "PROPOSED", ownerId: "user_1" });
  });

  it("reports invalid arguments as a tool error with field issues the model can fix", async () => {
    const r = await client.callTool({ name: "size_audience", arguments: { minLtv: -1 } });
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ error: "invalid_arguments" });
    expect((r.structuredContent as { issues: Record<string, unknown> }).issues).toHaveProperty("minLtv");
  });

  it("reports an unknown tool as a tool error that names the real tools", async () => {
    const r = await client.callTool({ name: "send_campaign", arguments: {} });
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ error: "unknown_tool" });
    expect(JSON.stringify(r.content)).toContain("size_audience");
  });

  it("expands the propose-campaign prompt into the Loopwise workflow", async () => {
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name)).toEqual(["propose-campaign"]);

    const r = await client.getPrompt({ name: "propose-campaign", arguments: { goal: "win back dormant customers" } });
    expect(r.messages).toHaveLength(1);
    expect(r.messages[0].role).toBe("user");
    const text = (r.messages[0].content as { text: string }).text;
    expect(text).toContain("win back dormant customers");
    expect(text.indexOf("get_campaign_learnings")).toBeLessThan(text.indexOf("analyse_audience"));
    expect(text.indexOf("analyse_audience")).toBeLessThan(text.indexOf("propose_campaign"));
  });

  it("rejects a prompt without a goal", async () => {
    await expect(client.getPrompt({ name: "propose-campaign", arguments: {} })).rejects.toThrow(/goal/);
  });

  it("lists its resources and the campaign template, and rejects unknown URIs", async () => {
    const { resources } = await client.listResources();
    expect(resources.map((r) => r.uri)).toEqual(["loopwise://learnings", "loopwise://segments"]);
    const { resourceTemplates } = await client.listResourceTemplates();
    expect(resourceTemplates.map((t) => t.uriTemplate)).toEqual(["loopwise://campaigns/{id}"]);
    await expect(client.readResource({ uri: "loopwise://customers" })).rejects.toThrow(/Unknown resource/);
  });
});
