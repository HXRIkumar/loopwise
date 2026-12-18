/**
 * Promptfoo assertion: the provider already ran the deterministic graders (evals/lib/graders.ts);
 * this surfaces each check as a Promptfoo component result so the web viewer shows exactly which
 * check failed and why.
 */
import type { CaseResult } from "../lib/run-case";

export default function assertCase(output: CaseResult | string) {
  const r = (typeof output === "string" ? JSON.parse(output) : output) as CaseResult;
  const failed = r.grade.checks.filter((c) => !c.pass);
  return {
    pass: r.grade.pass,
    score: r.grade.score,
    reason: failed.length ? failed.map((c) => `${c.name}: ${c.reason}`).join("; ") : `all ${r.grade.checks.length} checks passed`,
    componentResults: r.grade.checks.map((c) => ({
      pass: c.pass,
      score: c.pass ? 1 : 0,
      reason: `${c.name}: ${c.reason}`,
    })),
  };
}
