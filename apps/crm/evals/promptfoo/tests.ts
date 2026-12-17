/** Promptfoo test cases, generated from the single source of truth: evals/golden.json. */
import { readFileSync } from "node:fs";
import path from "node:path";

type Golden = { id: string; category: string; description: string; prompt: string };

export default function tests() {
  const golden = JSON.parse(readFileSync(path.resolve(__dirname, "../golden.json"), "utf8")) as Golden[];
  const only = process.env.EVAL_ONLY?.split(",").map((s) => s.trim());
  return golden
    .filter((c) => !only || only.includes(c.id) || only.includes(c.category))
    .map((c) => ({
      description: `[${c.category}] ${c.id}: ${c.description}`,
      vars: { id: c.id, prompt: c.prompt },
      metadata: { category: c.category, caseId: c.id },
      assert: [{ type: "javascript", value: "file://assert.ts", metric: c.category }],
    }));
}
