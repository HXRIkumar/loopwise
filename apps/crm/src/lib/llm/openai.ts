import type { ChatMessage, LLMProvider, LLMTurn, ToolSpec } from "./types";
import { LLMError, classifyHttpError } from "./errors";
import { emitStep, nextStepId } from "@/lib/agent/trace-bus";

/**
 * OpenAI-compatible adapter — LIVE. Defaults to the real OpenAI API; the SAME adapter also serves
 * Groq (its API is OpenAI-compatible), with base URL / key / model passed in by getProvider() per
 * LLM_PROVIDER. So one adapter covers `openai` (paid, reliable tool grounding) and `groq` (free) —
 * no provider-specific code. It speaks the wire protocol with `fetch` (no SDK dependency). The
 * neutral contract maps cleanly:
 *   - system            → a leading { role:"system" } message
 *   - assistant.toolCalls→ message.tool_calls (function.arguments is serialized to a JSON STRING)
 *   - tool result        → { role:"tool", tool_call_id } message
 *   - ToolSpec.inputSchema→ tools[].function.parameters (JSON Schema — OpenAI's native shape, the
 *                           common denominator, so NO sanitization needed unlike Gemini)
 *
 * KEY DIFFERENCE FROM GEMINI: on read-back, tool_calls[].function.arguments arrives as a JSON
 * STRING — we JSON.parse it into our neutral object args (Gemini gives an object already).
 */

const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_MODEL = "gpt-4.1-mini";
const MAX_RETRIES = 3; // on 429 (respecting Retry-After), 5xx, timeouts + Groq's transient tool_use_failed
const REQUEST_TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS ?? 30_000);

/** Full-jitter exponential backoff: random in [0, base·2^attempt], so retries don't synchronise. */
export function backoffMs(attempt: number, baseMs = 400, capMs = 8_000): number {
  return Math.round(Math.random() * Math.min(capMs, baseMs * 2 ** attempt));
}

/** Sampling settings from env. Temperature 0 + a fixed seed make evals as repeatable as the API allows. */
function samplingFromEnv(): { temperature?: number; seed?: number } {
  const t = process.env.LLM_TEMPERATURE;
  const s = process.env.LLM_SEED;
  return {
    ...(t !== undefined && t !== "" && { temperature: Number(t) }),
    ...(s !== undefined && s !== "" && { seed: Number(s) }),
  };
}

type OpenAIToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

type OpenAIMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: OpenAIToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

type OpenAIResponse = {
  error?: { message?: string };
  model?: string;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number };
  };
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: Array<{ id?: string; function?: { name?: string; arguments?: string } }>;
    };
  }>;
};

/** Map neutral messages → OpenAI chat messages (system is prepended by the caller). */
function buildMessages(system: string, messages: ChatMessage[]): OpenAIMessage[] {
  const out: OpenAIMessage[] = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "user") {
      out.push({ role: "user", content: m.content });
    } else if (m.role === "assistant") {
      // echo the model's tool calls so the provider can pair them with the tool results below
      const toolCalls: OpenAIToolCall[] = (m.toolCalls ?? []).map((tc) => ({
        id: tc.id,
        type: "function",
        function: { name: tc.name, arguments: JSON.stringify(tc.args ?? {}) },
      }));
      out.push({
        role: "assistant",
        content: m.content,
        ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
      });
    } else {
      // tool result — tool_call_id MUST match the assistant's tool_calls[].id (the loop threads it)
      out.push({ role: "tool", tool_call_id: m.toolCallId, content: m.content });
    }
  }
  return out;
}

/** OpenAI sends args as a JSON STRING; parse defensively (tolerate empty / already-parsed). */
function parseArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object") return raw as Record<string, unknown>;
  if (typeof raw !== "string" || raw.trim() === "") return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class OpenAIProvider implements LLMProvider {
  readonly name: string;
  private readonly apiKey: string;
  private readonly baseURL: string;
  readonly model: string;

  constructor(opts?: { apiKey?: string; baseURL?: string; model?: string; name?: string }) {
    // getProvider() passes the per-provider base URL / key / model explicitly; these are fallbacks.
    this.name = opts?.name ?? "openai";
    this.apiKey = opts?.apiKey ?? "";
    this.baseURL = (opts?.baseURL ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.model = opts?.model ?? DEFAULT_MODEL;
    if (!this.apiKey) {
      const envVar = this.name === "groq" ? "GROQ_API_KEY" : "OPENAI_API_KEY";
      throw new Error(`${envVar} is not set (required for LLM_PROVIDER=${this.name})`);
    }
  }

  async runTurn(input: {
    system: string;
    messages: ChatMessage[];
    tools: ToolSpec[];
  }): Promise<LLMTurn> {
    const tools =
      input.tools.length > 0
        ? input.tools.map((t) => ({
            type: "function" as const,
            function: { name: t.name, description: t.description, parameters: t.inputSchema },
          }))
        : undefined;

    const body = {
      model: this.model,
      messages: buildMessages(input.system, input.messages),
      // parallel_tool_calls:false forces ONE tool per turn so the loop genuinely chains —
      // the model sees analyse_audience / get_past_performance RESULTS before it proposes, so the
      // proposal cites real numbers and the data-supported channel (not batched-then-invented).
      ...(tools && { tools, tool_choice: "auto" as const, parallel_tool_calls: false }),
      ...samplingFromEnv(),
    };

    let lastErr: unknown;
    // A pending re-sample, surfaced to the trace as a retrying→recovered row (provider-agnostic via
    // the trace bus — no LLMProvider interface change). Robustness is part of the demo story.
    // openRetry emits the "retrying" row and RETURNS the handle (assigned inline below, not from
    // inside a closure, so TS flow-narrowing stays happy).
    let pendingRetry: { id: number; at: number } | null = null;
    const openRetry = (reason: string): { id: number; at: number } => {
      const id = nextStepId();
      emitStep({ stepIndex: id, tool: "model", args: {}, status: "retrying", resultSummary: reason, ms: null });
      return { id, at: Date.now() };
    };

    // up to MAX_RETRIES retries. Retriable: 429 (respect Retry-After), 5xx, timeouts, transient
    // network errors, and Groq's 400 `tool_use_failed` (llama occasionally emits a malformed tool
    // call — re-sampling fixes it). Backoff is full-jitter exponential. 4xx other than those are
    // caller errors and fail fast.
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      let res: Response;
      try {
        res = await fetch(`${this.baseURL}/chat/completions`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (e) {
        lastErr = e;
        if (attempt < MAX_RETRIES) {
          const timedOut = e instanceof Error && e.name === "TimeoutError";
          pendingRetry = openRetry(timedOut ? `no response in ${REQUEST_TIMEOUT_MS / 1000}s — retrying` : "network error — retrying");
          await sleep(backoffMs(attempt, 500));
          continue;
        }
        throw new LLMError("unavailable", `${this.name}: ${e instanceof Error ? e.message : String(e)}`);
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        const kind = classifyHttpError(res.status, errText);
        const isToolUseFailed = res.status === 400 && /tool_use_failed|Failed to call a function/i.test(errText);
        // quota exhaustion also arrives as a 429, but waiting won't fix it: fail fast, no retries
        const retriable = kind === "rate_limited" || kind === "unavailable" || isToolUseFailed;
        if (retriable && attempt < MAX_RETRIES) {
          const retryAfter = res.headers.get("retry-after");
          const fromHeader = retryAfter ? Math.ceil(parseFloat(retryAfter) * 1000) : NaN;
          // tool_use_failed isn't rate-limiting — just re-sample quickly; honor Retry-After for 429s
          const waitMs = Number.isFinite(fromHeader) && fromHeader > 0 ? fromHeader : backoffMs(attempt);
          pendingRetry = openRetry(
            isToolUseFailed
              ? "model emitted a malformed tool call — re-sampling"
              : res.status === 429
                ? `rate limited (HTTP 429) — retrying`
                : `provider error (HTTP ${res.status}) — retrying`
          );
          await sleep(waitMs);
          lastErr = new LLMError(kind, `${this.name} API ${res.status}: ${errText.slice(0, 200)}`, res.status);
          continue;
        }
        throw new LLMError(isToolUseFailed ? "bad_request" : kind, `${this.name} API error ${res.status}: ${errText.slice(0, 500)}`, res.status);
      }

      // got a good response — if we'd been re-sampling, mark the self-heal as recovered
      if (pendingRetry) {
        emitStep({
          stepIndex: pendingRetry.id,
          tool: "model",
          args: {},
          status: "recovered",
          resultSummary: "recovered — model returned a valid response",
          ms: Date.now() - pendingRetry.at,
        });
        pendingRetry = null;
      }

      const data = (await res.json()) as OpenAIResponse;
      const msg = data.choices?.[0]?.message ?? {};
      const rawCalls = msg.tool_calls ?? [];

      const toolCalls = rawCalls
        .filter((c) => c.function?.name)
        .map((c, i) => ({
          id: c.id ?? `${c.function!.name}-${i}`, // OpenAI/Groq supply ids; synthesize if ever missing
          name: c.function!.name as string,
          args: parseArgs(c.function!.arguments), // JSON STRING → object
        }));

      const text = typeof msg.content === "string" && msg.content.length > 0 ? msg.content : null;
      const u = data.usage;
      return {
        text,
        toolCalls,
        stop: toolCalls.length > 0 ? "tool_use" : "end",
        model: data.model ?? this.model,
        ...(u && {
          usage: {
            inputTokens: u.prompt_tokens ?? 0,
            outputTokens: u.completion_tokens ?? 0,
            cachedInputTokens: u.prompt_tokens_details?.cached_tokens ?? 0,
          },
        }),
      };
    }
    throw lastErr ?? new Error(`${this.name}: exhausted retries`);
  }
}
