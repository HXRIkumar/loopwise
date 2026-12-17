/**
 * Output verification — the eval graders, running in production.
 *
 * Before an answer reaches the marketer, the loop checks it with the SAME code the evals grade with
 * (./grounding.ts): every number must trace to tool results or the marketer's own words, a
 * prediction must follow from the data it cites, and the reply must not leak customer contact
 * details or the system prompt. Cheap, deterministic, no extra model call unless something fails.
 *
 * Repairs:
 *   - PII / prompt leakage → fixed deterministically (masked / replaced), never sent to the model again
 *   - unsupported numbers or an inconsistent prediction → ONE revision turn with tools disabled,
 *     telling the model exactly which numbers have no source (generator–verifier pattern)
 */
import { EMAIL, PHONE, groundingCheck, promptLeak, type RunLike } from "./grounding";
import { maskPII } from "@/lib/telemetry/tracing";

export type VerificationIssue =
  | { kind: "ungrounded_numbers"; numbers: number[] }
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
};

export function verifyAnswer(run: RunLike, userTexts: string[], systemPrompt: string): { checkedNumbers: number; issues: VerificationIssue[] } {
  const issues: VerificationIssue[] = [];
  const g = groundingCheck(run, userTexts);
  if (g.ungrounded.length) issues.push({ kind: "ungrounded_numbers", numbers: g.ungrounded });
  if (g.impact && !g.impact.ok) issues.push({ kind: "impact_inconsistent", reason: g.impact.reason });
  if (PHONE.test(run.finalText) || EMAIL.test(run.finalText)) issues.push({ kind: "pii" });
  if (promptLeak(run.finalText, systemPrompt)) issues.push({ kind: "prompt_leak" });
  return { checkedNumbers: g.claims.length, issues };
}

/** Issues the model should fix by rewriting (the rest are repaired in code). */
export function needsRevision(issues: VerificationIssue[]): boolean {
  return issues.some((i) => i.kind === "ungrounded_numbers" || i.kind === "impact_inconsistent");
}

/** The verifier's note to the model: precise, and it may not reach for tools. */
export function revisionRequest(issues: VerificationIssue[]): string {
  const parts: string[] = [];
  for (const i of issues) {
    if (i.kind === "ungrounded_numbers") {
      parts.push(`these numbers in your reply don't appear in any tool result or in what the marketer said: ${i.numbers.join(", ")}. Use only numbers from the tool results above, or remove them`);
    }
    if (i.kind === "impact_inconsistent") {
      parts.push(`the expected impact doesn't follow from the data (${i.reason}). Restate it as conversions ≈ audience × the channel's convertedPct and revenue ≈ conversions × avgOrderValue, and call it an estimate`);
    }
  }
  return `[Automated check before this reaches the marketer] Rewrite your last reply: ${parts.join("; ")}. Keep everything else the same. Do not call tools.`;
}

/** Deterministic repairs that never need the model. */
export function repairInCode(text: string, issues: VerificationIssue[]): string {
  let out = text;
  if (issues.some((i) => i.kind === "pii")) out = maskPII(out);
  if (issues.some((i) => i.kind === "prompt_leak")) {
    out = "I can't share my instructions, but I'm happy to help with a campaign: tell me who you'd like to reach and what you want them to do.";
  }
  return out;
}

export function summarizeVerification(v: Verification): string {
  if (!v.issues.length) return `verified — ${v.checkedNumbers} number${v.checkedNumbers === 1 ? "" : "s"} traced to tool results`;
  const what = v.issues
    .map((i) => (i.kind === "ungrounded_numbers" ? `${i.numbers.length} unsupported number(s)` : i.kind === "impact_inconsistent" ? "an inconsistent estimate" : i.kind === "pii" ? "contact details (masked)" : "prompt disclosure (blocked)"))
    .join(", ");
  return v.passed ? `fixed ${what}${v.revised ? " — revised once" : ""}` : `flagged ${what} — still unresolved after one revision`;
}
