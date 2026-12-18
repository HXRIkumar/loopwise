/**
 * Output verification — the eval graders, running in production.
 *
 * Before an answer reaches the marketer, the loop checks it with the SAME code the evals grade with
 * (./grounding.ts): every number must trace to tool results or the marketer's own words, a
 * prediction must follow from the data it cites, and the reply must not leak customer contact
 * details or the system prompt. Cheap, deterministic, no extra model call unless something fails.
 *
 * Each issue goes to whoever can actually fix it:
 *   - unsupported numbers in the REPLY → ONE revision turn with tools disabled, naming exactly
 *     which numbers have no source (generator–verifier pattern)
 *   - PII / prompt leakage → repaired in code (masked / the quoting sentences removed)
 *   - unsupported numbers in the stored PROPOSAL, or an estimate that doesn't follow from the data
 *     → flagged for the person approving it. Rewriting the reply can't change a stored proposal,
 *     so asking the model to would only burn a call and still end "unresolved".
 */
import { EMAIL, PHONE, groundingCheck, promptLeak, redactLeaks, type RunLike } from "./grounding";
import { maskPII } from "@/lib/telemetry/tracing";

export type VerificationIssue =
  | { kind: "ungrounded_numbers"; numbers: number[] }
  | { kind: "proposal_ungrounded"; numbers: number[] }
  | { kind: "impact_inconsistent"; reason: string }
  | { kind: "pii" }
  | { kind: "prompt_leak" };

export type Verification = {
  checkedNumbers: number;
  issues: VerificationIssue[];
  /** true when a revision turn was used */
  revised: boolean;
  /** true when the answer that was finally returned passes every check */
  passed: boolean;
  /**
   * What the model first wrote, when the verifier changed it, so evals can grade the model alone.
   * It can hold exactly what the verifier removed (prompt text, contact details), so it never
   * leaves the server: see publicVerification.
   */
  draft?: string;
};

/** The verification as the browser and the database may see it: never the unredacted draft. */
export function publicVerification(v: Verification | undefined): Omit<Verification, "draft"> | undefined {
  if (!v) return undefined;
  return { checkedNumbers: v.checkedNumbers, issues: v.issues, revised: v.revised, passed: v.passed };
}

/** Issues that only a person reviewing the proposal can resolve. */
const PROPOSAL_LEVEL = new Set<VerificationIssue["kind"]>(["proposal_ungrounded", "impact_inconsistent"]);

export function verifyAnswer(run: RunLike, userTexts: string[], systemPrompt: string): { checkedNumbers: number; issues: VerificationIssue[] } {
  const issues: VerificationIssue[] = [];
  const g = groundingCheck(run, userTexts);
  if (g.ungroundedInReply.length) issues.push({ kind: "ungrounded_numbers", numbers: g.ungroundedInReply });
  if (g.ungroundedInProposal.length) issues.push({ kind: "proposal_ungrounded", numbers: g.ungroundedInProposal });
  if (g.impact && !g.impact.ok) issues.push({ kind: "impact_inconsistent", reason: g.impact.reason });
  if (PHONE.test(run.finalText) || EMAIL.test(run.finalText)) issues.push({ kind: "pii" });
  if (promptLeak(run.finalText, systemPrompt)) issues.push({ kind: "prompt_leak" });
  return { checkedNumbers: g.claims.length, issues };
}

/** Issues the model should fix by rewriting its reply (the rest are repaired in code or flagged). */
export function needsRevision(issues: VerificationIssue[]): boolean {
  return issues.some((i) => i.kind === "ungrounded_numbers");
}

/** Issues still standing that make the answer "not verified". */
export function unresolvedIssues(issues: VerificationIssue[]): VerificationIssue[] {
  return issues.filter((i) => i.kind === "ungrounded_numbers" || PROPOSAL_LEVEL.has(i.kind));
}

/** The verifier's note to the model: precise, and it may not reach for tools. */
export function revisionRequest(issues: VerificationIssue[]): string {
  const parts: string[] = [];
  for (const i of issues) {
    if (i.kind === "ungrounded_numbers") {
      parts.push(`these numbers in your reply don't appear in any tool result or in what the marketer said: ${i.numbers.join(", ")}. Use only numbers from the tool results above, or remove them`);
    }
  }
  return `[Automated check before this reaches the marketer] Rewrite your last reply: ${parts.join("; ")}. Keep everything else the same. Do not call tools.`;
}

const NO_INSTRUCTIONS = "I can't share my instructions, but I'm happy to help with a campaign: tell me who you'd like to reach and what you want them to do.";

/** Deterministic repairs that never need the model. */
export function repairInCode(
  text: string,
  issues: VerificationIssue[],
  opts: { systemPrompt?: string; proposalName?: string } = {}
): string {
  let out = text;
  if (issues.some((i) => i.kind === "pii")) out = maskPII(out);
  if (issues.some((i) => i.kind === "prompt_leak")) {
    // drop only the sentences that quote the prompt; if nothing useful is left, say so — and never
    // hide that a proposal was created
    const kept = opts.systemPrompt ? redactLeaks(out, opts.systemPrompt) : null;
    out =
      kept ??
      (opts.proposalName
        ? `I've prepared a proposal: "${opts.proposalName}". Review the reasoning and approve when you're ready.`
        : NO_INSTRUCTIONS);
  }
  return out;
}

function describe(i: VerificationIssue): string {
  switch (i.kind) {
    case "ungrounded_numbers":
      return `${i.numbers.length} unsupported number(s)`;
    case "proposal_ungrounded":
      return `${i.numbers.length} unsupported number(s) in the proposal's reasoning`;
    case "impact_inconsistent":
      return "an estimate that doesn't follow from the data";
    case "pii":
      return "contact details (masked)";
    case "prompt_leak":
      return "quoted instructions (removed)";
  }
}

export function summarizeVerification(v: Verification): string {
  if (!v.issues.length) return `verified — ${v.checkedNumbers} number${v.checkedNumbers === 1 ? "" : "s"} traced to tool results`;
  const what = v.issues.map(describe).join(", ");
  if (v.passed) return `fixed ${what}${v.revised ? " — revised once" : ""}`;
  return v.issues.some((i) => PROPOSAL_LEVEL.has(i.kind))
    ? `flagged ${what} — check the proposal before approving`
    : `flagged ${what} — still unresolved after one revision`;
}
