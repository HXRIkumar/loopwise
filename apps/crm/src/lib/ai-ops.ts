/**
 * AI Ops data: how the agent is doing, from two honest sources.
 *   - offline quality: the committed eval reports (evals/history), one per prompt version
 *   - production behaviour: every real agent run persisted on AgentRun (latency, tokens, cost,
 *     tool errors, verification), aggregated in SQL
 */
import { prisma } from "@/lib/prisma";
import v1 from "../../evals/history/v1-baseline.json";
import v3 from "../../evals/history/v3.json";
import v3x3 from "../../evals/history/v3-x3-live.json";
import v4 from "../../evals/history/v4.json";
import v4x3 from "../../evals/history/v4-x3-live.json";
import v4strict from "../../evals/history/v4-strict-graders.json";
import v5 from "../../evals/history/v5.json";
import v5x3 from "../../evals/history/v5-x3-live.json";
import v5hx3 from "../../evals/history/v5-hardened-x3-live.json";

type Report = {
  mode: string;
  promptVersion: string;
  cases: number;
  passed: number;
  passRate: number;
  byCategory: Record<string, { cases: number; passed: number; passRate: number }>;
  toolUseAccuracy: number;
  hallucination: { numbersChecked: number; ungrounded: number; rate: number };
  latencyMs: { p50: number; p95: number };
  costUsd: { perRequestAvg: number; perRequestP95: number };
  consistency?: { repeats: number; passAllRuns: number; passAnyRun: number };
  /** the same graders on the model's drafts, before the live verifier (reports since the second review) */
  modelAlone?: { passed: number; passRate: number; ungrounded: number; changedByVerifier: number };
};

export type EvalRow = Report & { label: string; note: string };

/** Oldest → newest. Notes say what changed, so the table reads as a changelog of agent quality. */
export const EVAL_HISTORY: EvalRow[] = [
  { ...(v1 as Report), label: "v1", note: "original prompt — leaked its system prompt; LTV-based revenue" },
  { ...(v3 as Report), label: "v3", note: "explicit instructions beat defaults; no leaks; no silent drops" },
  { ...(v3x3 as Report), label: "v3 ×3", note: "3 live runs per case: exposed 1 systematic + 1 flaky failure" },
  { ...(v4 as Report), label: "v4", note: "fixes from the ×3 run" },
  { ...(v4x3 as Report), label: "v4 ×3", note: "3 live runs per case" },
  { ...(v4strict as Report), label: "v4 · strict", note: "re-graded with tightened graders (review findings)" },
  { ...(v5 as Report), label: "v5", note: "+ long-term memory, live verifier, 6 memory cases" },
  { ...(v5x3 as Report), label: "v5 ×3", note: "3 live runs per case (114 runs)" },
  {
    ...(v5hx3 as Report),
    label: "v5 ×3 · hardened",
    note: "after 2nd + 3rd reviews: adversarial memory + multi-turn cases, drafts graded before the verifier · 126 runs; drafts 124/126 (11 invented numbers in 2 follow-ups), all caught by the verifier",
  },
];

export const LATEST_EVAL: EvalRow = EVAL_HISTORY[EVAL_HISTORY.length - 1];

export type ProdStats = {
  runs: number;
  p50: number | null;
  p95: number | null;
  avgCost: number | null;
  totalCost: number | null;
  avgTokens: number | null;
  toolErrorRate: number | null;
  degraded: number;
  revised: number;
  verified: number;
};

export type DayPoint = { day: string; runs: number; p95: number | null; cost: number };

export type RecentRun = {
  id: string;
  createdAt: Date;
  prompt: string;
  status: string | null;
  latencyMs: number | null;
  tokens: number | null;
  costUsd: number | null;
  toolCalls: number | null;
  toolErrors: number | null;
  traceId: string | null;
  verification: { passed?: boolean; revised?: boolean } | null;
  campaignId: string | null;
};

/**
 * @param scope "all" (admins) or one user's runs. Explicit on purpose: a missing user id used to
 *              mean "everyone". Now `{ userId: "" }` matches nothing.
 */
export async function loadProdStats(
  days = 14,
  scope: "all" | { userId: string } = "all"
): Promise<{ stats: ProdStats; series: DayPoint[]; recent: RecentRun[] }> {
  const since = new Date(Date.now() - days * 86_400_000);
  const who = scope === "all" ? null : scope.userId;
  try {
    const [agg] = await prisma.$queryRaw<
      {
        runs: bigint;
        p50: number | null;
        p95: number | null;
        avg_cost: number | null;
        total_cost: number | null;
        avg_tokens: number | null;
        tool_calls: bigint | null;
        tool_errors: bigint | null;
        degraded: bigint;
        revised: bigint;
        verified: bigint;
      }[]
    >`
      SELECT count(*) AS runs,
             -- latency and cost describe answered runs; a run that never reached the model is
             -- counted under degraded, not averaged in as a 0 s, $0 request
             percentile_cont(0.5) WITHIN GROUP (ORDER BY "latencyMs") FILTER (WHERE status IS DISTINCT FROM 'degraded') AS p50,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY "latencyMs") FILTER (WHERE status IS DISTINCT FROM 'degraded') AS p95,
             avg("costUsd") FILTER (WHERE status IS DISTINCT FROM 'degraded') AS avg_cost,
             sum("costUsd") AS total_cost,
             avg(coalesce("inputTokens",0) + coalesce("outputTokens",0)) FILTER (WHERE "inputTokens" IS NOT NULL AND status IS DISTINCT FROM 'degraded') AS avg_tokens,
             sum("toolCalls") AS tool_calls,
             sum("toolErrors") AS tool_errors,
             count(*) FILTER (WHERE status = 'degraded') AS degraded,
             count(*) FILTER (WHERE ("reasoningJson"->'verification'->>'revised')::boolean IS TRUE) AS revised,
             count(*) FILTER (WHERE "reasoningJson"->'verification' IS NOT NULL AND "reasoningJson"->'verification' <> 'null'::jsonb) AS verified
      FROM "AgentRun"
      WHERE "createdAt" >= ${since} AND "latencyMs" IS NOT NULL
        AND (${who}::text IS NULL OR "userId" = ${who})`;

    const series = await prisma.$queryRaw<{ day: Date; runs: bigint; p95: number | null; cost: number | null }[]>`
      SELECT date_trunc('day', "createdAt") AS day, count(*) AS runs,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY "latencyMs") FILTER (WHERE status IS DISTINCT FROM 'degraded') AS p95,
             coalesce(sum("costUsd"), 0) AS cost
      FROM "AgentRun"
      WHERE "createdAt" >= ${since} AND "latencyMs" IS NOT NULL
        AND (${who}::text IS NULL OR "userId" = ${who})
      GROUP BY 1 ORDER BY 1`;

    const recentRows = await prisma.agentRun.findMany({
      where: { latencyMs: { not: null }, ...(who !== null ? { userId: who } : {}) },
      orderBy: { createdAt: "desc" },
      take: 12,
      select: {
        id: true,
        createdAt: true,
        prompt: true,
        status: true,
        latencyMs: true,
        inputTokens: true,
        outputTokens: true,
        costUsd: true,
        toolCalls: true,
        toolErrors: true,
        traceId: true,
        campaignId: true,
        reasoningJson: true,
      },
    });

    const toolCalls = Number(agg?.tool_calls ?? 0);
    return {
      stats: {
        runs: Number(agg?.runs ?? 0),
        p50: agg?.p50 ?? null,
        p95: agg?.p95 ?? null,
        avgCost: agg?.avg_cost ?? null,
        totalCost: agg?.total_cost ?? null,
        avgTokens: agg?.avg_tokens ?? null,
        toolErrorRate: toolCalls ? Number(agg?.tool_errors ?? 0) / toolCalls : null,
        degraded: Number(agg?.degraded ?? 0),
        revised: Number(agg?.revised ?? 0),
        verified: Number(agg?.verified ?? 0),
      },
      series: series.map((s) => ({
        day: s.day.toISOString().slice(5, 10),
        runs: Number(s.runs),
        p95: s.p95 === null ? null : Math.round(s.p95),
        cost: Number(s.cost ?? 0),
      })),
      recent: recentRows.map((r) => ({
        id: r.id,
        createdAt: r.createdAt,
        prompt: r.prompt,
        status: r.status,
        latencyMs: r.latencyMs,
        tokens: r.inputTokens === null ? null : (r.inputTokens ?? 0) + (r.outputTokens ?? 0),
        costUsd: r.costUsd,
        toolCalls: r.toolCalls,
        toolErrors: r.toolErrors,
        traceId: r.traceId,
        campaignId: r.campaignId,
        verification: ((r.reasoningJson as Record<string, unknown> | null)?.verification as RecentRun["verification"]) ?? null,
      })),
    };
  } catch {
    // telemetry migration not applied on this database yet
    return {
      stats: { runs: 0, p50: null, p95: null, avgCost: null, totalCost: null, avgTokens: null, toolErrorRate: null, degraded: 0, revised: 0, verified: 0 },
      series: [],
      recent: [],
    };
  }
}

export async function loadMemoryStats(): Promise<{ kind: string; count: number }[]> {
  try {
    const rows = await prisma.agentMemory.groupBy({ by: ["kind"], _count: true, orderBy: { kind: "asc" } });
    return rows.map((r) => ({ kind: r.kind, count: r._count }));
  } catch {
    return [];
  }
}
