#!/usr/bin/env node
/**
 * One command from clone to running app:  npm run up
 *
 *   1. creates .env from .env.example on first run (with fresh random secrets)
 *   2. starts Postgres in Docker (docker-compose.yml) unless DATABASE_URL is already reachable
 *   3. applies migrations (additive `migrate deploy`)
 *   4. seeds demo data only if the database has no customers yet, and upserts the demo users
 *   5. starts the CRM (http://localhost:3000) and the channel service (http://localhost:4000)
 *
 *   npm run up -- --no-start    set everything up but don't start the servers
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const crm = path.join(root, "apps/crm");
const step = (msg) => console.log(`\x1b[36m→\x1b[0m ${msg}`);
const fail = (msg) => {
  console.error(`\x1b[31m✗\x1b[0m ${msg}`);
  process.exit(1);
};

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", cwd: root, ...opts });
  if (r.status !== 0) fail(`${cmd} ${args.join(" ")} failed`);
}

// 1. env ------------------------------------------------------------------------------------------
const envPath = path.join(root, ".env");
if (!existsSync(envPath)) {
  step("creating .env from .env.example (fill in OPENAI_API_KEY to enable the agent)");
  copyFileSync(path.join(root, ".env.example"), envPath);
  const secret = () => randomBytes(32).toString("hex");
  const text = readFileSync(envPath, "utf8")
    .replace(/^AUTH_SECRET=""/m, `AUTH_SECRET="${secret()}"`)
    .replace(/^WEBHOOK_SIGNING_SECRET=""/m, `WEBHOOK_SIGNING_SECRET="${secret()}"`);
  writeFileSync(envPath, text);
}
for (const f of [".env.local", ".env"]) {
  const p = path.join(root, f);
  if (existsSync(p)) process.loadEnvFile(p);
}
if (!process.env.DATABASE_URL) fail("DATABASE_URL is not set in .env");
process.env.DIRECT_URL ||= process.env.DATABASE_URL;

// This script migrates and seeds. Never do that to a remote (possibly production) database by accident.
const dbHost = new URL(process.env.DATABASE_URL).hostname;
if (!["localhost", "127.0.0.1", "::1", "[::1]", "host.docker.internal"].includes(dbHost) && !process.argv.includes("--allow-remote")) {
  fail(`DATABASE_URL points at ${dbHost}, not a local database. This script migrates and seeds; re-run with --allow-remote if you really mean it.`);
}

// 2. database ------------------------------------------------------------------------------------
function reachable(url, timeoutMs = 1500) {
  const u = new URL(url);
  return new Promise((resolve) => {
    const socket = net.connect({ host: u.hostname, port: Number(u.port || 5432) });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

if (await reachable(process.env.DATABASE_URL)) {
  step(`database reachable at ${new URL(process.env.DATABASE_URL).host}`);
} else {
  step("starting Postgres in Docker (docker compose up -d --wait postgres)");
  if (spawnSync("docker", ["info"], { stdio: "ignore" }).status !== 0) {
    fail("Docker isn't running and DATABASE_URL isn't reachable. Start Docker Desktop, or point DATABASE_URL at a Postgres.");
  }
  run("docker", ["compose", "up", "-d", "--wait", "postgres"]);
}

// 3. migrations ----------------------------------------------------------------------------------
step("applying migrations");
run("npx", ["prisma", "migrate", "deploy"], { cwd: crm });

// 4. seed ----------------------------------------------------------------------------------------
const require = createRequire(path.join(crm, "package.json"));
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const customers = await prisma.customer.count();
await prisma.$disconnect();
if (customers === 0) {
  step("seeding demo customers + orders");
  run("npx", ["prisma", "db", "seed"], { cwd: crm });
} else {
  step(`database already has ${customers} customers, skipping seed`);
}
step("upserting demo users (see NEEDS-HARI-V2.md / scripts/seed-users.ts)");
run("npx", ["tsx", "scripts/seed-users.ts"], { cwd: crm });

// 5. start ---------------------------------------------------------------------------------------
if (process.argv.includes("--no-start")) {
  step("setup complete (--no-start)");
  process.exit(0);
}
step("starting CRM on http://localhost:3000 and channel service on http://localhost:4000");
const child = spawn("npm", ["run", "dev"], { cwd: root, stdio: "inherit", env: process.env });
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code) => process.exit(code ?? 0));
