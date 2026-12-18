#!/usr/bin/env node
/**
 * See your traces with no backend:  npm run traces
 * then start the CRM with OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318.
 *
 * A tiny OTLP/HTTP (JSON) receiver that prints each GenAI span — model calls with tokens and cost,
 * tool calls, agent runs — as it arrives. For real use point the same env var at Langfuse, Arize
 * Phoenix or Jaeger instead; nothing in the app changes.
 */
import http from "node:http";

const PORT = Number(process.env.PORT ?? 4318);
const val = (v) => v?.stringValue ?? v?.intValue ?? v?.doubleValue ?? v?.boolValue;
const dim = (s) => `\x1b[2m${s}\x1b[0m`;

function describe(name, a) {
  if (a["gen_ai.operation.name"] === "chat") {
    const cost = a["loopwise.llm.cost_usd"];
    return `${name}  in=${a["gen_ai.usage.input_tokens"]} (cached ${a["gen_ai.usage.cache_read.input_tokens"] ?? 0}) out=${a["gen_ai.usage.output_tokens"]}${cost !== undefined ? `  $${Number(cost).toFixed(5)}` : ""}`;
  }
  if (a["gen_ai.operation.name"] === "execute_tool") {
    return `${name}${a["loopwise.tool.error_kind"] ? `  ✗ ${a["loopwise.tool.error_kind"]}` : ""}`;
  }
  if (a["gen_ai.operation.name"] === "invoke_agent") {
    const cost = a["loopwise.agent.cost_usd"];
    return `${name}  turns=${a["loopwise.agent.turns"]} tools=${a["loopwise.agent.tool_calls"]} tokens=${a["gen_ai.usage.input_tokens"]}/${a["gen_ai.usage.output_tokens"]}${cost !== undefined ? `  $${Number(cost).toFixed(5)}` : ""}`;
  }
  return null;
}

http
  .createServer((req, res) => {
    if (req.method !== "POST" || !req.url?.startsWith("/v1/traces")) {
      res.writeHead(200, { "content-type": "text/plain" });
      return res.end("Loopwise OTLP sink: point OTEL_EXPORTER_OTLP_ENDPOINT here; spans print in the terminal.\n");
    }
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      try {
        for (const rs of JSON.parse(body).resourceSpans ?? []) {
          for (const ss of rs.scopeSpans ?? []) {
            for (const s of ss.spans ?? []) {
              const a = Object.fromEntries((s.attributes ?? []).map((x) => [x.key, val(x.value)]));
              const line = describe(s.name, a);
              if (!line) continue; // only GenAI spans; framework spans are noise here
              const ms = Math.round((Number(s.endTimeUnixNano) - Number(s.startTimeUnixNano)) / 1e6);
              console.log(`${dim(s.traceId.slice(0, 8))}  ${String(ms).padStart(6)} ms  ${line}`);
            }
          }
        }
      } catch {
        console.log(dim(`(skipped ${req.headers["content-type"] ?? "unknown"} payload, ${body.length} bytes, on ${req.url})`));
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
    });
  })
  .listen(PORT, () => console.log(`OTLP sink on http://localhost:${PORT} — waiting for spans…`));
