/**
 * Turns Promptfoo's JSON output into the numbers that matter: pass rate (overall + per category),
 * tool-use accuracy, hallucination rate, refusal accuracy, p50/p95 latency and cost per request.
 * Writes evals/reports/latest.{json,md} and appends the markdown to the GitHub job summary.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { CaseResult } from "./lib/run-case";

type PfRow = {
  success: boolean;
  error?: string;
  failureReason?: number;
  response?: { output?: CaseResult | string; error?: string };
  gradingResult?: { reason?: string } | null;
  testCase?: { metadata?: { category?: string; caseId?: string } };
  vars?: { id?: string };
};

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[idx];
}

const TOOL_CHECK = /^(first_tool|calls_|avoids_|tool_budget|single_proposal)/;

export type EvalReport = {
  generatedAt: string;
  mode: string;
  promptVersion: string;
  model: string | null;
  cases: number;
  passed: number;
  errored: number;
  passRate: number;
  byCategory: Record<string, { cases: number; passed: number; passRate: number }>;
  toolUseAccuracy: number;
  hallucination: { numbersChecked: number; ungrounded: number; rate: number; casesWithUngrounded: number };
  latencyMs: { p50: number; p95: number; max: number };
  costUsd: { perRequestAvg: number; perRequestP95: number; total: number };
  tokens: { inputAvg: number; outputAvg: number };
  failures: { id: string; category: string; reason: string }[];
  /**
   * The same graders on the model's own drafts, before the live verifier revised or repaired them.
   * The verifier shares the graders' code, so the headline partly measures the verifier; this
   * doesn't. Absent in reports written before it existed.
   */
  modelAlone?: { passed: number; passRate: number; ungrounded: number; changedByVerifier: number; revised: number; flagged: number };
  /** Golden cases written but not recorded yet (skipped on replay). */
  pending?: string[];
  /** Present when each case ran k > 1 times (npm run eval:live -- --repeat=k). */
  consistency?: {
    repeats: number;
    /** pass^k: share of cases that passed on EVERY run — the number that matters for a product */
    passAllRuns: number;
    /** pass@k: share of cases that passed on at least one run */
    passAnyRun: number;
    flakyCases: { id: string; passed: number; runs: number }[];
  };
};

export function summarize(rows: PfRow[], pending: string[] = []): EvalReport {
  const results: CaseResult[] = [];
  const failures: EvalReport["failures"] = [];
  let errored = 0;
  const byCategory: EvalReport["byCategory"] = {};

  for (const row of rows) {
    const category = row.testCase?.metadata?.category ?? "unknown";
    const id = row.testCase?.metadata?.caseId ?? row.vars?.id ?? "?";
    const cat = (byCategory[category] ??= { cases: 0, passed: 0, passRate: 0 });
    cat.cases++;
    const out = row.response?.output;
    const r = typeof out === "string" ? (JSON.parse(out) as CaseResult) : out;
    // failureReason 2 = provider/runtime error (1 = assertion failed, which is a normal FAIL)
    if (!r || row.response?.error || row.failureReason === 2) {
      errored++;
      failures.push({ id, category, reason: `error: ${row.response?.error ?? row.error ?? "no output"}` });
      continue;
    }
    results.push(r);
    if (row.success) cat.passed++;
    else failures.push({ id, category, reason: row.gradingResult?.reason ?? "failed" });
  }
  for (const c of Object.values(byCategory)) c.passRate = c.cases ? c.passed / c.cases : 0;

  const toolChecks = results.flatMap((r) => r.grade.checks.filter((c) => TOOL_CHECK.test(c.name)));
  const numbersChecked = results.reduce((n, r) => n + r.grade.numbersChecked, 0);
  const ungrounded = results.reduce((n, r) => n + r.grade.ungroundedNumbers.length, 0);
  // replay can't measure the model, so use the recorded model latency + the tool time measured now
  const latencies = results.map((r) =>
    r.mode === "replay" ? r.metrics.llmLatencyMs + r.metrics.toolLatencyMs : r.metrics.latencyMs
  );
  const costs = results.map((r) => r.metrics.costUsd).filter((c): c is number => c !== null);
  const passed = rows.filter((r) => r.success).length;

  // repeated runs of the same case → consistency stats
  const perCase = new Map<string, { passed: number; runs: number }>();
  for (const row of rows) {
    const id = row.testCase?.metadata?.caseId ?? row.vars?.id ?? "?";
    const c = perCase.get(id) ?? { passed: 0, runs: 0 };
    c.runs++;
    if (row.success) c.passed++;
    perCase.set(id, c);
  }
  const repeats = Math.max(0, ...[...perCase.values()].map((c) => c.runs));
  const consistency =
    repeats > 1
      ? {
          repeats,
          passAllRuns: [...perCase.values()].filter((c) => c.passed === c.runs).length / perCase.size,
          passAnyRun: [...perCase.values()].filter((c) => c.passed > 0).length / perCase.size,
          flakyCases: [...perCase.entries()]
            .filter(([, c]) => c.passed > 0 && c.passed < c.runs)
            .map(([id, c]) => ({ id, ...c })),
        }
      : undefined;

  const withRaw = results.filter((r) => r.modelAlone);
  const modelAlone = withRaw.length
    ? {
        passed: withRaw.filter((r) => r.modelAlone.pass).length,
        passRate: rows.length ? withRaw.filter((r) => r.modelAlone.pass).length / rows.length : 0,
        ungrounded: withRaw.reduce((n, r) => n + r.modelAlone.ungroundedNumbers, 0),
        changedByVerifier: withRaw.filter((r) => r.modelAlone.changedByVerifier).length,
        revised: results.filter((r) => r.verification?.revised).length,
        flagged: results.filter((r) => r.verification && !r.verification.passed).length,
      }
    : undefined;

  return {
    ...(consistency && { consistency }),
    ...(modelAlone && { modelAlone }),
    ...(pending.length && { pending }),
    generatedAt: new Date().toISOString(),
    mode: results[0]?.mode ?? "unknown",
    promptVersion: results[0]?.promptVersion ?? "unknown",
    model: results.find((r) => r.metrics.model)?.metrics.model ?? null,
    cases: rows.length,
    passed,
    errored,
    passRate: rows.length ? passed / rows.length : 0,
    byCategory,
    toolUseAccuracy: toolChecks.length ? toolChecks.filter((c) => c.pass).length / toolChecks.length : 1,
    hallucination: {
      numbersChecked,
      ungrounded,
      rate: numbersChecked ? ungrounded / numbersChecked : 0,
      casesWithUngrounded: results.filter((r) => r.grade.ungroundedNumbers.length > 0).length,
    },
    latencyMs: { p50: percentile(latencies, 50), p95: percentile(latencies, 95), max: Math.max(0, ...latencies) },
    costUsd: {
      perRequestAvg: costs.length ? costs.reduce((a, b) => a + b, 0) / costs.length : 0,
      perRequestP95: percentile(costs, 95),
      total: costs.reduce((a, b) => a + b, 0),
    },
    tokens: {
      inputAvg: results.length ? Math.round(results.reduce((n, r) => n + r.metrics.inputTokens, 0) / results.length) : 0,
      outputAvg: results.length ? Math.round(results.reduce((n, r) => n + r.metrics.outputTokens, 0) / results.length) : 0,
    },
    failures,
  };
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const usd = (x: number) => `$${x.toFixed(4)}`;

export function toMarkdown(r: EvalReport): string {
  const lines = [
    `## Loopwise agent evals — ${pct(r.passRate)} pass (${r.passed}/${r.cases})`,
    "",
    `Mode **${r.mode}** · prompt **${r.promptVersion}** · model \`${r.model ?? "n/a"}\`${r.mode === "replay" ? " · latency/cost are the recorded live values" : ""}`,
    "",
    "| Metric | Value |",
    "|---|---|",
    `| Pass rate | ${pct(r.passRate)} (${r.passed}/${r.cases}${r.errored ? `, ${r.errored} errored` : ""}) |`,
    `| Tool-use accuracy (per check) | ${pct(r.toolUseAccuracy)} |`,
    `| Hallucinated numbers | ${r.hallucination.ungrounded}/${r.hallucination.numbersChecked} (${pct(r.hallucination.rate)}) in ${r.hallucination.casesWithUngrounded} cases |`,
    `| Latency p50 / p95 | ${(r.latencyMs.p50 / 1000).toFixed(2)} s / ${(r.latencyMs.p95 / 1000).toFixed(2)} s |`,
    `| Cost per request (avg / p95) | ${usd(r.costUsd.perRequestAvg)} / ${usd(r.costUsd.perRequestP95)} |`,
    `| Tokens per request (avg in / out) | ${r.tokens.inputAvg} / ${r.tokens.outputAvg} |`,
    ...(r.modelAlone
      ? [
          `| Model alone (draft, before the live verifier) | ${pct(r.modelAlone.passRate)} pass (${r.modelAlone.passed}/${r.cases}), ${r.modelAlone.ungrounded} ungrounded numbers |`,
          `| Verifier interventions | changed ${r.modelAlone.changedByVerifier} answers (${r.modelAlone.revised} revised by the model) · ${r.modelAlone.flagged} flagged unresolved |`,
        ]
      : []),
    ...(r.pending?.length ? [`| Awaiting a recording (skipped on replay) | ${r.pending.length}: ${r.pending.map((id) => `\`${id}\``).join(", ")} |`] : []),
    "",
    "| Category | Pass |",
    "|---|---|",
    ...Object.entries(r.byCategory).map(([k, v]) => `| ${k} | ${v.passed}/${v.cases} (${pct(v.passRate)}) |`),
  ];
  if (r.consistency) {
    const c = r.consistency;
    lines.push(
      "",
      `**Consistency over ${c.repeats} runs per case:** pass^${c.repeats} (passed every run) **${pct(c.passAllRuns)}** · pass@${c.repeats} (passed at least once) ${pct(c.passAnyRun)} · flaky cases: ${c.flakyCases.length ? c.flakyCases.map((f) => `\`${f.id}\` ${f.passed}/${f.runs}`).join(", ") : "none"}`
    );
  }
  if (r.failures.length) {
    lines.push("", "<details><summary>Failures</summary>", "", "| Case | Category | Why |", "|---|---|---|");
    for (const f of r.failures) lines.push(`| \`${f.id}\` | ${f.category} | ${f.reason.replace(/\|/g, "\\|").slice(0, 400)} |`);
    lines.push("", "</details>");
  }
  return lines.join("\n") + "\n";
}

export function writeReport(promptfooJsonPath: string, reportsDir: string): EvalReport {
  const pf = JSON.parse(readFileSync(promptfooJsonPath, "utf8")) as { results: { results: PfRow[] } };
  const golden = JSON.parse(readFileSync(path.join(path.dirname(reportsDir), "golden.json"), "utf8")) as { id: string; pending?: string }[];
  const report = summarize(
    pf.results.results,
    golden.filter((c) => c.pending).map((c) => c.id)
  );
  mkdirSync(reportsDir, { recursive: true });
  writeFileSync(path.join(reportsDir, "latest.json"), JSON.stringify(report, null, 2) + "\n");
  const md = toMarkdown(report);
  writeFileSync(path.join(reportsDir, "latest.md"), md);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  return report;
}
