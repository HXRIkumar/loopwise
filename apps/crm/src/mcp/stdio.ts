/**
 * stdio entrypoint for local MCP clients (Claude Desktop, Claude Code, Cursor, the MCP Inspector):
 *
 *   npm run mcp        # dotenv -e .env.local -e .env -- tsx src/mcp/stdio.ts
 *
 * Caller identity: MCP_USER_ID (a User.id) owns the campaigns this server proposes, and that user's
 * role scopes the data (see ./context.ts); unset = unowned.
 *
 * On stdio, stdout IS the protocol channel: one stray byte there corrupts the JSON-RPC stream.
 * So before anything can log, the shared pino logger is pointed at stderr (fd 2) and console.log /
 * info / debug are routed to stderr too. Only the transport writes to stdout.
 */
import pino from "pino";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { logger } from "@/lib/logger";
import { createMcpServer } from "./server";
import { resolveMcpContext } from "./context";

// lib/logger.ts has no destination option, so swap the stream on the existing instance. Nothing has
// logged yet, and every child logger reads the stream through its prototype, so all of them follow.
(logger as unknown as Record<symbol, unknown>)[pino.symbols.streamSym] = pino.destination({ fd: 2, sync: true });
console.log = console.info = console.debug = console.error;

async function main() {
  const ctx = await resolveMcpContext();
  const userId = ctx.userId;
  const server = createMcpServer({ ctx });
  await server.connect(new StdioServerTransport());
  logger.info({ userId }, "loopwise MCP server listening on stdio");
}

main().catch((err) => {
  logger.fatal({ err }, "loopwise MCP server failed to start");
  process.exit(1);
});
