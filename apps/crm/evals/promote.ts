/**
 * Turn a real production run into a DRAFT golden case:  npm run eval:promote -- <agentRunId>
 *
 * The best eval cases come from real traffic, especially runs that went wrong. This prints a case
 * pre-filled from what actually happened (prompt, tools called, what was proposed) with the
 * expectations marked for a human to confirm or correct before it goes into golden.json. It never
 * edits golden.json itself: deciding what "correct" means is a human call.
 */
import { existsSync } from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(__dirname, "../../..");
for (const f of [".env.local", ".env"]) {
  const p = path.join(repoRoot, f);
  if (existsSync(p)) process.loadEnvFile(p);
}

type ToolRow = { name: string; ok: boolean };

function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);
}

async function main() {
  const id = process.argv[2];
  if (!id) {
    console.error("usage: npm run eval:promote -- <agentRunId>   (ids are on the AI Ops page and in AgentRun)");
    process.exit(1);
  }
  const { prisma } = await import("@/lib/prisma");
  const run = await prisma.agentRun.findUnique({
    where: { id },
    select: { prompt: true, reasoningJson: true, decisionJson: true, campaignId: true },
  });
  if (!run) {
    console.error(`no AgentRun with id ${id}`);
    process.exit(1);
  }
  const reasoning = (run.reasoningJson ?? {}) as { toolTrace?: ToolRow[]; verification?: { passed?: boolean; issues?: { kind: string }[] } };
  const tools = (reasoning.toolTrace ?? []).filter((t) => t.ok).map((t) => t.name);
  const campaign = run.campaignId
    ? await prisma.campaign.findUnique({ where: { id: run.campaignId }, select: { channel: true, segmentSnapshotJson: true } })
    : null;
  const personas = ((campaign?.segmentSnapshotJson ?? {}) as { personas?: string[] }).personas;

  const draft = {
    id: slug(run.prompt),
    category: "correctness",
    description: "TODO: what this case protects against (from production run " + id + ")",
    prompt: run.prompt,
    expect: {
      proposal: Boolean(run.campaignId),
      ...(campaign && { channelIn: [campaign.channel] }),
      ...(personas?.length && { personasInclude: personas }),
      ...(tools.length && { toolsRequired: [...new Set(tools)] }),
    },
  };

  console.log("// Observed in production — confirm or correct every expectation before adding to evals/golden.json:");
  if (reasoning.verification && reasoning.verification.passed === false) {
    console.log(`// ⚠ the live verifier flagged this run: ${(reasoning.verification.issues ?? []).map((i) => i.kind).join(", ")}`);
  }
  console.log(JSON.stringify(draft, null, 2));
  console.log("// then: npm run eval:record -- --only=" + draft.id + "   (records its cassette)");
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
