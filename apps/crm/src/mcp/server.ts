/**
 * Loopwise as an MCP server: the agent's tool registry, a few read-only resources and one prompt,
 * for any MCP client (Claude Desktop, Claude Code, Cursor, the MCP Inspector).
 *
 * Built on the SDK's low-level `Server` so each tool's existing JSON Schema goes to the client
 * verbatim (no second description of the tools to drift). Every call runs through `executeTool`,
 * so MCP gets the same validation, timeouts, tracing and sanitized errors as the in-app agent.
 *
 * Transport-agnostic: `stdio.ts` serves it to local clients, `app/api/mcp/route.ts` over HTTP.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
  type CallToolResult,
  type Tool as McpTool,
} from "@modelcontextprotocol/sdk/types.js";
import { TOOLS, type Tool, type ToolContext } from "@/lib/agent/tools";
import { executeTool, type ToolExecution } from "@/lib/agent/execute-tool";
import { getCampaignLearnings } from "@/lib/learnings-data";
import { SegmentFilterSchema, describeFilter } from "@/lib/segment";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";

export const SERVER_NAME = "loopwise";
export const SERVER_VERSION = "0.1.0";

const INSTRUCTIONS = `Loopwise is an AI marketing CRM. These tools read live CRM data and can PROPOSE campaigns.
Nothing is ever sent from here: propose_campaign saves a campaign with status PROPOSED, and a marketer must approve it in the Loopwise app before any message goes out.
Call get_campaign_learnings first, size the audience with analyse_audience, then call propose_campaign once, citing the numbers the tools returned.`;

const LEARNINGS_URI = "loopwise://learnings";
const SEGMENTS_URI = "loopwise://segments";
const CAMPAIGN_URI_TEMPLATE = "loopwise://campaigns/{id}";
const CAMPAIGN_URI = /^loopwise:\/\/campaigns\/([A-Za-z0-9_-]+)$/;

const PROPOSE_PROMPT = "propose-campaign";

/** "propose_campaign" → "Propose campaign" */
function titleFor(name: string): string {
  const words = name.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function toMcpTool(tool: Tool): McpTool {
  const title = titleFor(tool.spec.name);
  return {
    name: tool.spec.name,
    title,
    description: tool.spec.description,
    inputSchema: tool.spec.inputSchema as McpTool["inputSchema"],
    annotations: {
      title,
      readOnlyHint: tool.readOnly,
      destructiveHint: false, // the writers only add rows (a PROPOSED campaign, a memory note); nothing edits, deletes or sends
      idempotentHint: tool.readOnly,
      openWorldHint: false,
    },
  };
}

/** Text for clients that only read `content`; the same JSON as `structuredContent` when it's an object. */
function toCallToolResult(exec: ToolExecution): CallToolResult {
  const text = JSON.stringify(exec.result ?? null);
  const json: unknown = JSON.parse(text); // plain JSON (Dates → strings), identical to the text
  const isObject = json !== null && typeof json === "object" && !Array.isArray(json);
  return {
    content: [{ type: "text", text }],
    ...(isObject && { structuredContent: json as Record<string, unknown> }),
    ...(!exec.ok && { isError: true }),
  };
}

function proposePromptText(goal: string): string {
  return `Goal: ${goal}

Plan ONE Loopwise campaign for this goal, following the Loopwise workflow:
1. Call get_campaign_learnings first. It is the source of truth for what has worked (per-channel conversion, attributed revenue, sample sizes, confidence). If hasData is false, say there is no campaign history yet. Do not also call get_past_performance.
2. Call analyse_audience to size and profile the segment you have in mind.
3. Optionally call draft_message for on-brand copy (keep the {name} and {offer} placeholders).
4. Call propose_campaign exactly once. In reasoning.summary and reasoning.dataPoints, cite the exact numbers the tools returned. Never invent numbers, and respect low-confidence flags.

Then tell me in one or two sentences what you proposed and why. The proposal waits for a marketer to approve it in Loopwise; nothing is sent until then.`;
}

/** Saved segments: definitions only (a filter is an audience rule, not customer data). */
async function listSegments() {
  const rows = await prisma.segment.findMany({
    select: { id: true, name: true, description: true, filterJson: true },
    orderBy: { createdAt: "desc" },
  });
  return { segments: rows.map((s) => ({ id: s.id, name: s.name, description: s.description, filter: s.filterJson })) };
}

/** One campaign's plan and outcome size. Deliberately no communications or customers (no PII). */
async function getCampaignSummary(id: string) {
  const c = await prisma.campaign.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      goal: true,
      status: true,
      channel: true,
      audienceSize: true,
      offer: true,
      messageTemplate: true,
      segmentSnapshotJson: true,
      expectedImpactJson: true,
      reasoningJson: true,
      createdAt: true,
    },
  });
  if (!c) return null;
  // Only a valid filter is echoed back, so nothing else stored in the snapshot can leak out.
  const filter = SegmentFilterSchema.safeParse(c.segmentSnapshotJson);
  return {
    id: c.id,
    name: c.name,
    goal: c.goal,
    status: c.status,
    channel: c.channel,
    audienceSize: c.audienceSize,
    offer: c.offer,
    messageTemplate: c.messageTemplate,
    segment: filter.success ? { description: describeFilter(filter.data), filter: filter.data } : null,
    expectedImpact: c.expectedImpactJson,
    reasoning: c.reasoningJson,
    createdAt: c.createdAt.toISOString(),
  };
}

/** The loader for a resource URI, or null when the URI isn't one of ours. Loaders return null for "not found". */
function resourceLoader(uri: string): (() => Promise<unknown>) | null {
  if (uri === LEARNINGS_URI) return () => getCampaignLearnings();
  if (uri === SEGMENTS_URI) return () => listSegments();
  const m = CAMPAIGN_URI.exec(uri);
  if (m) return () => getCampaignSummary(m[1]);
  return null;
}

/**
 * A Loopwise MCP server bound to one caller. `ctx.userId` owns any campaign it proposes;
 * `tools` defaults to the real registry (tests inject fakes).
 */
export function createMcpServer(opts: { ctx: ToolContext; tools?: Record<string, Tool> }): Server {
  const { ctx } = opts;
  const tools = opts.tools ?? TOOLS;

  const server = new Server(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { capabilities: { tools: {}, resources: {}, prompts: {} }, instructions: INSTRUCTIONS }
  );

  // ---------- tools ----------
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: Object.values(tools).map(toMcpTool),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
    const { name, arguments: args } = req.params;
    const exec = await executeTool(tools, name, args ?? {}, ctx, { callId: String(extra.requestId) });
    logger.info(
      { tool: name, ok: exec.ok, ms: exec.ms, errorKind: exec.errorKind, requestId: ctx.requestId },
      "mcp tool call"
    );
    return toCallToolResult(exec);
  });

  // ---------- resources ----------
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [
      {
        uri: LEARNINGS_URI,
        name: "campaign-learnings",
        title: "Campaign learnings",
        description:
          "What has worked in fired campaigns: per-channel conversion and attributed revenue with sample sizes and confidence flags.",
        mimeType: "application/json",
      },
      {
        uri: SEGMENTS_URI,
        name: "segments",
        title: "Saved segments",
        description: "Saved audience segments (id, name, description, filter). A filter can be passed to analyse_audience.",
        mimeType: "application/json",
      },
    ],
  }));

  server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => ({
    resourceTemplates: [
      {
        uriTemplate: CAMPAIGN_URI_TEMPLATE,
        name: "campaign",
        title: "Campaign",
        description: "One campaign's status, channel, audience size, segment and the agent's reasoning. No customer data.",
        mimeType: "application/json",
      },
    ],
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
    const { uri } = req.params;
    const load = resourceLoader(uri);
    if (!load) throw new McpError(ErrorCode.InvalidParams, `Unknown resource: ${uri}`);

    let data: unknown;
    try {
      data = await load();
    } catch (e) {
      // Same policy as tools: the real error (SQL, hosts) goes to the logs, never to the client.
      logger.error({ err: e, uri, requestId: ctx.requestId }, "mcp resource read failed");
      throw new McpError(ErrorCode.InternalError, `Could not read ${uri}: the data is temporarily unavailable.`);
    }
    if (data === null) throw new McpError(ErrorCode.InvalidParams, `Resource not found: ${uri}`);

    return { contents: [{ uri, mimeType: "application/json", text: JSON.stringify(data) }] };
  });

  // ---------- prompts ----------
  server.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts: [
      {
        name: PROPOSE_PROMPT,
        title: "Propose a campaign",
        description: "Plan one campaign for a goal using the Loopwise workflow: learnings, audience, then a proposal for human approval.",
        arguments: [
          {
            name: "goal",
            description: "The business goal, e.g. \"win back customers who haven't ordered in 90 days\"",
            required: true,
          },
        ],
      },
    ],
  }));

  server.setRequestHandler(GetPromptRequestSchema, async (req) => {
    const { name, arguments: args } = req.params;
    if (name !== PROPOSE_PROMPT) throw new McpError(ErrorCode.InvalidParams, `Unknown prompt: ${name}`);
    const goal = args?.goal?.trim();
    if (!goal) throw new McpError(ErrorCode.InvalidParams, "Missing required argument: goal");
    return {
      description: `Propose a Loopwise campaign for: ${goal}`,
      messages: [{ role: "user", content: { type: "text", text: proposePromptText(goal) } }],
    };
  });

  return server;
}
