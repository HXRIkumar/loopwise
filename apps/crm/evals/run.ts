/**
 * One command for the whole eval: reset + seed the eval DB, run Promptfoo over the golden set,
 * write the report, and fail if the pass rate is below the bar.
 *
 *   npm run eval                 replay recorded model turns (free, deterministic — what CI runs)
 *   npm run eval:record          call OpenAI live and re-record cassettes
 *   npm run eval:live            call OpenAI live, don't touch cassettes
 *   npm run eval -- --only=refusal,typos     subset by category or case id
 *   npm run eval:live -- --repeat=3          each case 3×: reports pass^k, pass@k and flaky cases
 *
 * EVAL_MIN_PASS_RATE (default 0.9) is the gate.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { resetEvalDatabase } from "./db";
import { toMarkdown, writeReport } from "./summarize";

const EVALS = __dirname;
const REPORTS = path.join(EVALS, "reports");
const PROMPTFOO_VERSION = "0.128.0";

function arg(name: string): string | undefined {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit?.split("=").slice(1).join("=");
}

async function main() {
  const repoRoot = path.resolve(EVALS, "../../..");
  for (const f of [".env.local", ".env"]) {
    const p = path.join(repoRoot, f);
    if (existsSync(p)) process.loadEnvFile(p);
  }
  const mode = arg("mode") ?? process.env.EVAL_MODE ?? "replay";
  const only = arg("only");
  const repeat = Number(arg("repeat") ?? 1);
  if (!Number.isInteger(repeat) || repeat < 1) throw new Error("--repeat must be a positive integer");
  if (repeat > 1 && mode !== "live") {
    // replay is deterministic (k identical runs) and record would keep only the last run's cassette
    throw new Error("--repeat only makes sense with --mode=live");
  }
  const minPassRate = Number(process.env.EVAL_MIN_PASS_RATE ?? 0.9);

  if (!process.argv.includes("--skip-db")) {
    process.stdout.write("→ resetting eval database… ");
    await resetEvalDatabase();
    process.stdout.write("done\n");
  }

  const out = path.join(REPORTS, "promptfoo-results.json");
  const pf = spawnSync(
    "npx",
    [
      "-y",
      `promptfoo@${PROMPTFOO_VERSION}`,
      "eval",
      "-c",
      path.join(EVALS, "promptfoo/promptfooconfig.yaml"),
      "-o",
      out,
      "--no-progress-bar",
      ...(repeat > 1 ? ["--repeat", String(repeat)] : []),
      ...(process.env.CI ? ["--no-write"] : []),
    ],
    {
      cwd: path.join(EVALS, "promptfoo"),
      stdio: ["ignore", "inherit", "inherit"],
      env: {
        ...process.env,
        EVAL_MODE: mode,
        ...(only && { EVAL_ONLY: only }),
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import tsx`.trim(),
        PROMPTFOO_DISABLE_TELEMETRY: "1",
        PROMPTFOO_DISABLE_UPDATE: "1",
      },
    }
  );
  // promptfoo exits 100 when any test fails; the pass-rate gate below decides instead
  if (!existsSync(out)) {
    console.error(`promptfoo produced no results (exit ${pf.status})`);
    process.exit(1);
  }

  const report = writeReport(out, REPORTS);
  console.log("\n" + toMarkdown(report));
  if (report.passRate < minPassRate) {
    console.error(`✗ pass rate ${(report.passRate * 100).toFixed(1)}% is below the ${(minPassRate * 100).toFixed(0)}% bar`);
    process.exit(1);
  }
  console.log(`✓ pass rate ${(report.passRate * 100).toFixed(1)}% ≥ ${(minPassRate * 100).toFixed(0)}%`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
