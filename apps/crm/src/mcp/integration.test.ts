/**
 * The MCP server against a real, seeded Postgres with the real tool registry. Skipped unless
 * TEST_DATABASE_URL is set; point it at a throwaway database, never the live one:
 *
 *   TEST_DATABASE_URL=postgresql://…/loopwise_mcp_test npx vitest run src/mcp/integration.test.ts
 *
 * Writes (a PROPOSED campaign, a segment) are removed again in afterAll.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

const TEST_DB = process.env.TEST_DATABASE_URL;
const OWNER = `mcp-test-${randomUUID()}`;

type Prisma = (typeof import("@/lib/prisma"))["prisma"];
type Structured = Record<string, unknown>;

describe.skipIf(!TEST_DB)("MCP server on a real database", () => {
  let prisma: Prisma;
  let client: Client;
  const campaignIds: string[] = [];
  let segmentId: string | undefined;

  /** Read a resource we expect to be one JSON text document. */
  async function readText(uri: string): Promise<string> {
    const { contents } = await client.readResource({ uri });
    expect(contents).toHaveLength(1);
    expect(contents[0]).toMatchObject({ uri, mimeType: "application/json" });
    if (!("text" in contents[0])) throw new Error(`${uri} returned a blob, not text`);
    return contents[0].text;
  }

  beforeAll(async () => {
    // Before the first import of lib/prisma, so the shared client points at the test DB.
    process.env.DATABASE_URL = TEST_DB;
    ({ prisma } = await import("@/lib/prisma"));
    const [{ current_database }] = await prisma.$queryRaw<{ current_database: string }[]>`SELECT current_database()`;
    if (current_database !== new URL(TEST_DB!).pathname.slice(1)) {
      throw new Error(`refusing to run: connected to "${current_database}", not the TEST_DATABASE_URL database`);
    }

    const { createMcpServer } = await import("./server");
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await createMcpServer({ ctx: { userId: OWNER, requestId: "mcp-integration" } }).connect(serverTransport);
    client = new Client({ name: "integration-test", version: "0.0.0" });
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client?.close();
    if (!prisma) return;
    if (campaignIds.length) await prisma.campaign.deleteMany({ where: { id: { in: campaignIds } } });
    if (segmentId) await prisma.segment.delete({ where: { id: segmentId } });
    await prisma.$disconnect();
  });

  it("analyse_audience counts the live segment", async () => {
    const r = await client.callTool({ name: "analyse_audience", arguments: { personas: ["DORMANT"] } });
    expect(r.isError).toBeFalsy();
    const expected = await prisma.customer.count({ where: { persona: "DORMANT" } });
    expect(expected).toBeGreaterThan(0); // the DB is seeded
    expect((r.structuredContent as Structured).count).toBe(expected);
  });

  it("get_campaign_learnings and loopwise://learnings return the same grounded summary", async () => {
    const tool = await client.callTool({ name: "get_campaign_learnings", arguments: {} });
    expect(tool.isError).toBeFalsy();
    expect(tool.structuredContent).toHaveProperty("hasData");

    const resource = JSON.parse(await readText("loopwise://learnings"));
    expect(resource.hasData).toBe((tool.structuredContent as Structured).hasData);
  });

  it("loopwise://segments lists saved segments", async () => {
    const seg = await prisma.segment.create({
      data: { name: `MCP test ${OWNER}`, description: "dormant win-back", filterJson: { personas: ["DORMANT"] } },
    });
    segmentId = seg.id;
    const { segments } = JSON.parse(await readText("loopwise://segments"));
    expect(segments).toContainEqual({
      id: seg.id,
      name: seg.name,
      description: "dormant win-back",
      filter: { personas: ["DORMANT"] },
    });
  });

  it("propose_campaign persists a PROPOSED campaign owned by the caller and sends nothing", async () => {
    const r = await client.callTool({
      name: "propose_campaign",
      arguments: {
        name: "MCP integration win-back",
        goal: "win back dormant customers",
        channel: "WHATSAPP",
        offer: "15% off",
        messageTemplate: "Hi {name}, we miss you. Enjoy {offer}.",
        segmentFilters: { personas: ["DORMANT"] },
        reasoning: { summary: "integration test", dataPoints: ["50 dormant customers"] },
      },
    });
    expect(r.isError).toBeFalsy();
    const { campaignId, status } = r.structuredContent as { campaignId: string; status: string };
    campaignIds.push(campaignId);
    expect(status).toBe("PROPOSED");

    const row = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { status: true, ownerId: true } });
    expect(row).toEqual({ status: "PROPOSED", ownerId: OWNER });
    // Human-in-the-loop holds: a proposal creates no communications (nothing is queued or sent).
    expect(await prisma.communication.count({ where: { campaignId } })).toBe(0);
  });

  it("loopwise://campaigns/{id} describes the campaign without customer PII", async () => {
    const [id] = campaignIds;
    const text = await readText(`loopwise://campaigns/${id}`);
    const campaign = JSON.parse(text);
    const audience = await prisma.customer.findMany({ where: { persona: "DORMANT" }, select: { email: true, phone: true } });

    expect(campaign).toMatchObject({
      id,
      status: "PROPOSED",
      channel: "WHATSAPP",
      audienceSize: audience.length,
      reasoning: { summary: "integration test" },
      segment: { filter: { personas: ["DORMANT"] } },
    });
    for (const c of audience) {
      expect(text).not.toContain(c.email);
      expect(text).not.toContain(c.phone);
    }
  });

  it("rejects a campaign that doesn't exist", async () => {
    await expect(client.readResource({ uri: "loopwise://campaigns/does-not-exist" })).rejects.toThrow(/not found/);
  });
});
