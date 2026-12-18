/**
 * Imported FIRST by every eval entrypoint: loads env files and points Prisma at the disposable eval
 * database before any app module creates a Prisma client.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { selectEvalDatabase } from "../db";

const repoRoot = path.resolve(__dirname, "../../../..");
// .env.local wins over .env (loadEnvFile never overrides variables that are already set)
for (const f of [".env.local", ".env"]) {
  const p = path.join(repoRoot, f);
  if (existsSync(p)) process.loadEnvFile(p);
}

process.env.LOG_LEVEL ??= "warn";
// temperature 0 + fixed seed: as repeatable as the API allows when recording
process.env.LLM_TEMPERATURE ??= "0";
process.env.LLM_SEED ??= "7";

export const EVAL_DATABASE_URL = selectEvalDatabase();
