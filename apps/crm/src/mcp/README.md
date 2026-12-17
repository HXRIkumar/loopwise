# Loopwise MCP server

Loopwise's agent tools, served over the [Model Context Protocol](https://modelcontextprotocol.io), so any MCP
client (Claude Desktop, Claude Code, Cursor, the MCP Inspector) can size audiences, read what has worked and
propose campaigns against the live CRM. A marketer still approves every campaign in the Loopwise app.

| File | Role |
| --- | --- |
| `server.ts` | `createMcpServer({ ctx, tools? })`: tools, resources and prompt, transport-agnostic |
| `stdio.ts` | Local entrypoint (`npm run mcp`) |
| `../app/api/mcp/route.ts` | Remote entrypoint: Streamable HTTP at `POST /api/mcp` |

The server wraps the same registry the in-app agent uses (`lib/agent/tools.ts`), and every call goes through
`executeTool`. MCP calls therefore get the same Zod validation, timeouts, OpenTelemetry spans and error
sanitizing as the in-app agent.

## What it exposes

**Tools** (JSON Schemas are passed through from the registry unchanged):

| Tool | `readOnlyHint` | `idempotentHint` | What it does |
| --- | --- | --- | --- |
| `get_campaign_learnings` | true | true | What worked in fired campaigns, with sample sizes and confidence. Call it first. |
| `analyse_audience` | true | true | Count and profile a segment (count, LTV, persona mix, small sample) |
| `draft_message` | true | true | On-brand copy with `{name}` / `{offer}` placeholders |
| `get_past_performance` | true | true | Older aggregate view, superseded by `get_campaign_learnings` |
| `propose_campaign` | false | false | Saves a campaign with status **PROPOSED**. It never sends anything. |

Every tool also has `destructiveHint: false` and `openWorldHint: false`, plus a `title`. A result is
returned as JSON text, and also as `structuredContent` when it is an object. Failures come back as
`isError: true` with a payload the model can act on: field-level `issues` for invalid arguments, the list of
real tools for an unknown name, and a generic "temporarily unavailable" message for internal errors. SQL,
hostnames and stack traces go only to the logs.

**Resources** (all `application/json`):

| URI | Contents |
| --- | --- |
| `loopwise://learnings` | The campaign learnings summary (same data as `get_campaign_learnings`) |
| `loopwise://segments` | Saved segments: `id`, `name`, `description`, `filter` |
| `loopwise://campaigns/{id}` (template) | Status, channel, audience size, segment, message template, expected impact, reasoning |

**Prompt:** `propose-campaign` (argument `goal`, required) expands into a user message that walks the
model through the Loopwise workflow: `get_campaign_learnings` first, then `analyse_audience`, then
`propose_campaign` exactly once, citing the numbers the tools returned.

## Run it locally (stdio)

From `apps/crm`, with the database configured in `.env.local` / `.env` (the same files the `db:*` scripts read):

```bash
npm run mcp        # dotenv -e .env.local -e .env -- tsx src/mcp/stdio.ts
```

| Env var | Meaning |
| --- | --- |
| `DATABASE_URL` | Postgres the tools read and write (required for any tool call) |
| `MCP_USER_ID` | Optional `User.id` that owns campaigns proposed through this server. Unset means unowned (visible to admins). |
| `LOG_LEVEL` | pino level, default `info`. Logs go to **stderr**. |

stdout is the JSON-RPC channel. `stdio.ts` sends the shared logger and `console.log` to stderr. When you
launch the server through npm, pass `--silent`: without it npm prints a `> @loopwise/crm mcp` banner to stdout,
which breaks the protocol.

### Claude Code

```bash
claude mcp add loopwise -- npm --silent --prefix /absolute/path/to/xeno-loop/apps/crm run mcp
# with an owner for proposed campaigns:
claude mcp add loopwise -e MCP_USER_ID=<user id> -- npm --silent --prefix /absolute/path/to/xeno-loop/apps/crm run mcp
```

### Claude Desktop

`~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or
`%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "loopwise": {
      "command": "npm",
      "args": ["--silent", "--prefix", "/absolute/path/to/xeno-loop/apps/crm", "run", "mcp"],
      "env": { "MCP_USER_ID": "<optional user id>" }
    }
  }
}
```

Claude Desktop does not load your shell profile. If `npm` comes from nvm or similar, set `"command"` to the
absolute path that `which npm` prints. Restart Claude Desktop after you edit the file.

### Cursor

`.cursor/mcp.json` takes the same `mcpServers` block as Claude Desktop.

### MCP Inspector

```bash
npx @modelcontextprotocol/inspector npm --silent --prefix /absolute/path/to/xeno-loop/apps/crm run mcp
```

This opens a web UI where you can list tools, call them with your own arguments, read the resources and
render the prompt.

## Run it remotely (Streamable HTTP)

`POST /api/mcp` on the deployed app. The endpoint is stateless (a fresh server for each request, plain JSON
replies), so it runs on serverless hosts. GET and DELETE return 405 because there are no sessions to stream
to or tear down.

| Env var | Meaning |
| --- | --- |
| `MCP_API_TOKEN` | Required. Without it the endpoint returns **503 "MCP over HTTP is disabled"**. Generate one with `openssl rand -hex 32`. |
| `MCP_USER_ID` | Optional `User.id` that owns campaigns proposed over HTTP |

Every request must send `Authorization: Bearer <MCP_API_TOKEN>`. A missing or wrong token gets a 401.

```bash
# Claude Code
claude mcp add --transport http loopwise https://<your-host>/api/mcp --header "Authorization: Bearer $MCP_API_TOKEN"
```

```json
// Cursor (.cursor/mcp.json)
{ "mcpServers": { "loopwise": { "url": "https://<your-host>/api/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

In the MCP Inspector, pick the "Streamable HTTP" transport, enter the URL and add the `Authorization` header.

## Safety model

- **Proposals only.** No tool can send, approve or fire a campaign. `propose_campaign` inserts a `PROPOSED`
  row and creates no communications. A marketer approves it in the app, and only then can it fire. The
  integration test checks that a proposal leaves zero `Communication` rows.
- **Honest annotations.** Read-only tools are marked `readOnlyHint: true`. The one writer is marked
  non-destructive and non-idempotent, because calling it twice creates two proposals. Clients can use these
  hints to decide when to ask before calling.
- **Closed by default over HTTP.** The endpoint is off until `MCP_API_TOKEN` is set. The token is compared
  in constant time, on SHA-256 digests so the token's length is not leaked either. The stdio server has no
  network surface. It runs with whatever database credentials its environment has.
- **No customer PII in resources.** Resources return aggregates, segment definitions and campaign plans,
  never customer emails or phones. A campaign's stored segment is echoed back only if it parses as a valid
  filter. The `analyse_audience` tool does return a small sample of customer names and LTVs, just as it
  does for the in-app agent.
- **No internal details leak.** Tool and resource failures show the client a generic message. The real error
  goes to the logs (stderr on stdio) and to the trace span.
- **One identity per server.** Whoever holds the token, or launches the stdio process, acts as `MCP_USER_ID`.
  Tools are not scoped per user, so they see the whole customer base, like the in-app agent.

## Tests

```bash
npx vitest run src/mcp src/app/api/mcp           # unit + stdio spawn + route tests (no DB)
TEST_DATABASE_URL=postgresql://…/loopwise_mcp_test npx vitest run src/mcp/integration.test.ts
```

The integration suite is skipped unless `TEST_DATABASE_URL` is set. It refuses to run if it is connected to
any other database, and it deletes the rows it creates. Point it at a migrated and seeded throwaway database,
never the live one.
