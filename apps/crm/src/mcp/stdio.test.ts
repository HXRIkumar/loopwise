import { describe, it, expect } from "vitest";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const crmRoot = fileURLToPath(new URL("../..", import.meta.url));

// Spawns the real entrypoint. If anything but the transport wrote to stdout (a log line, a console.log),
// the client would fail to parse it; the logs must arrive on stderr instead.
describe("stdio entrypoint", () => {
  it("speaks MCP on stdout and logs only to stderr", async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["--import", "tsx", "src/mcp/stdio.ts"],
      cwd: crmRoot,
      env: { PATH: process.env.PATH ?? "", LOG_LEVEL: "info" },
      stderr: "pipe",
    });
    let stderr = "";
    transport.stderr?.on("data", (d) => (stderr += d));
    const errors: Error[] = [];
    const client = new Client({ name: "stdio-test", version: "0.0.0" });
    client.onerror = (e) => errors.push(e);

    await client.connect(transport);
    try {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toContain("propose_campaign");

      // An unknown tool needs no DB, and the server logs every call — so a log line is produced.
      const r = await client.callTool({ name: "no_such_tool", arguments: {} });
      expect(r.isError).toBe(true);
    } finally {
      await client.close();
    }

    expect(errors).toEqual([]);
    expect(stderr).toContain('"msg":"mcp tool call"');
  }, 20_000);
});
