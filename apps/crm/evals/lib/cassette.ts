/**
 * Record/replay for LLM calls ("VCR" testing). A live eval run records every model turn per case
 * into evals/cassettes/<caseId>.json; CI replays them, so the full agent loop (real tools, real DB,
 * real graders) runs deterministically at zero cost.
 *
 * Each recorded turn stores a hash of the normalised request. If the prompt, a tool schema or a tool
 * result changes, the hash no longer matches and replay fails loudly with "re-record", instead of
 * silently grading a stale conversation.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { LLMProvider, LLMTurn, RunTurnInput } from "@/lib/llm";

export type EvalMode = "replay" | "record" | "live";

type RecordedTurn = {
  requestHash: string;
  response: Omit<LLMTurn, "latencyMs" | "costUsd">;
  latencyMs: number;
  costUsd?: number;
};

export type Cassette = {
  caseId: string;
  model: string | null;
  promptVersion: string;
  recordedAt: string;
  turns: RecordedTurn[];
};

export class CassetteMismatchError extends Error {
  constructor(caseId: string, detail: string) {
    super(`cassette for "${caseId}" is stale (${detail}). Re-record with: npm run eval:record`);
    this.name = "CassetteMismatchError";
  }
}

/**
 * Strip what legitimately varies between runs (generated ids, timestamps) so the hash only changes
 * when something meaningful does.
 */
export function normaliseRequest(input: RunTurnInput): string {
  return JSON.stringify(input)
    .replace(/\bc[a-z0-9]{24}\b/g, "<id>") // cuid
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, "<ts>") // ISO timestamps
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, "<date>"); // calendar dates (replay must not break at midnight)
}

export function requestHash(input: RunTurnInput): string {
  return createHash("sha256").update(normaliseRequest(input)).digest("hex").slice(0, 16);
}

export function cassettePath(dir: string, caseId: string): string {
  return path.join(dir, `${caseId}.json`);
}

export function loadCassette(dir: string, caseId: string): Cassette | null {
  const p = cassettePath(dir, caseId);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as Cassette) : null;
}

/** Replays a cassette turn by turn, verifying each request matches what was recorded. */
export class ReplayProvider implements LLMProvider {
  readonly name: string;
  readonly model?: string;
  private i = 0;
  constructor(private cassette: Cassette, providerName = "openai") {
    this.name = providerName;
    this.model = cassette.model ?? undefined;
  }
  async runTurn(input: RunTurnInput): Promise<LLMTurn> {
    const turn = this.cassette.turns[this.i++];
    if (!turn) throw new CassetteMismatchError(this.cassette.caseId, `the agent asked for turn ${this.i} but only ${this.cassette.turns.length} were recorded`);
    const hash = requestHash(input);
    if (hash !== turn.requestHash) {
      throw new CassetteMismatchError(this.cassette.caseId, `turn ${this.i} request changed: ${hash} ≠ ${turn.requestHash}`);
    }
    // the recorded latency/cost are replayed so reports show what the live run measured
    return { ...turn.response, latencyMs: turn.latencyMs, ...(turn.costUsd !== undefined && { costUsd: turn.costUsd }) };
  }
}

/** Wraps a live (telemetry-wrapped) provider and records each turn for later replay. */
export class RecordingProvider implements LLMProvider {
  readonly name: string;
  readonly model?: string;
  readonly turns: RecordedTurn[] = [];
  constructor(private inner: LLMProvider) {
    this.name = inner.name;
    this.model = inner.model;
  }
  async runTurn(input: RunTurnInput): Promise<LLMTurn> {
    const out = await this.inner.runTurn(input);
    const { latencyMs, costUsd, ...response } = out;
    this.turns.push({ requestHash: requestHash(input), response, latencyMs: latencyMs ?? 0, ...(costUsd !== undefined && { costUsd }) });
    return out;
  }
  save(dir: string, caseId: string, promptVersion: string): void {
    mkdirSync(dir, { recursive: true });
    const cassette: Cassette = {
      caseId,
      model: this.turns.at(-1)?.response.model ?? this.model ?? null,
      promptVersion,
      recordedAt: new Date().toISOString(),
      turns: this.turns,
    };
    writeFileSync(cassettePath(dir, caseId), JSON.stringify(cassette, null, 2) + "\n");
  }
}
