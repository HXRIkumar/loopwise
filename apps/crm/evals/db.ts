/**
 * Resolves and prepares the database the evals run against. Evals reseed it (clearing its rows), so the
 * resolver refuses any database whose name doesn't say it's disposable (contains "eval" or "test").
 */
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

export const CRM_ROOT = path.resolve(__dirname, "..");

/** EVAL_DATABASE_URL, else DATABASE_URL with the database renamed to `loopwise_eval`. */
export function evalDatabaseUrl(): string {
  const explicit = process.env.EVAL_DATABASE_URL;
  if (explicit) return explicit;
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("Set EVAL_DATABASE_URL (or DATABASE_URL to derive it from)");
  const u = new URL(base);
  u.pathname = "/loopwise_eval";
  u.searchParams.delete("pgbouncer");
  return u.toString();
}

export function assertDisposable(url: string): void {
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!/eval|test/i.test(name)) {
    throw new Error(`refusing to wipe database "${name}": eval databases must have "eval" or "test" in the name`);
  }
}

/** Point this process (Prisma, tools) at the eval DB. Must run before anything imports lib/prisma. */
export function selectEvalDatabase(): string {
  const url = evalDatabaseUrl();
  assertDisposable(url);
  process.env.DATABASE_URL = url;
  process.env.DIRECT_URL = url;
  return url;
}

function prismaBin(): string {
  const local = path.join(CRM_ROOT, "node_modules/.bin/prisma");
  return existsSync(local) ? local : path.join(CRM_ROOT, "../../node_modules/.bin/prisma");
}

/** CREATE DATABASE if it doesn't exist (connects to the server's `postgres` maintenance DB). */
function ensureDatabase(url: string): void {
  const u = new URL(url);
  const name = u.pathname.replace(/^\//, "");
  if (!/^[a-z0-9_]+$/i.test(name)) throw new Error(`unsafe database name "${name}"`);
  u.pathname = "/postgres";
  try {
    execFileSync(prismaBin(), ["db", "execute", "--url", u.toString(), "--stdin"], {
      cwd: CRM_ROOT,
      input: `CREATE DATABASE "${name}";`,
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch (e) {
    const msg = String((e as { stderr?: Buffer }).stderr ?? e);
    if (!/already exists/i.test(msg)) throw e;
  }
}

/**
 * Bring the eval DB to a known state WITHOUT destructive schema resets: create it if missing,
 * apply migrations (additive), run the project's seed (which clears and re-creates its demo rows),
 * then layer the deterministic campaign history and the prompt-injection fixture.
 */
export async function resetEvalDatabase(): Promise<void> {
  const url = selectEvalDatabase();
  const env = { ...process.env, DATABASE_URL: url, DIRECT_URL: url };
  ensureDatabase(url);
  execFileSync(prismaBin(), ["migrate", "deploy"], { cwd: CRM_ROOT, env, stdio: "pipe" });
  execFileSync(prismaBin(), ["db", "seed"], { cwd: CRM_ROOT, env, stdio: "pipe" });
  const { PrismaClient } = await import("@prisma/client");
  const { seedCampaignHistory, seedInjectionCustomer } = await import("./fixtures/campaign-history");
  const prisma = new PrismaClient({ datasourceUrl: url });
  try {
    // the project seed doesn't own these tables; clear them so no run inherits another's state
    await prisma.agentMemory.deleteMany();
    await prisma.idempotencyKey.deleteMany();
    await seedCampaignHistory(prisma);
    await seedInjectionCustomer(prisma);
  } finally {
    await prisma.$disconnect();
  }
}
