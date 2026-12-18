/**
 * The verifier must not "fix" correct answers. Each case here is a false positive or a wasted
 * revision that the second review reproduced.
 */
import { describe, it, expect } from "vitest";
import { runAgentLoop } from "./loop";
import { PUBLIC_PROMPT_TEXT, promptLeak, redactLeaks } from "./grounding";
import { SYSTEM_PROMPT } from "./prompts";
import { publicVerification } from "./verify";
import type { LLMProvider, LLMTurn, RunTurnInput } from "@/lib/llm";
import type { Tool } from "./tools";

const spec = (name: string) => ({ name, description: name, inputSchema: { type: "object", properties: {} } });
const tools: Record<string, Tool> = {
  get_campaign_learnings: {
    readOnly: true,
    spec: spec("get_campaign_learnings"),
    run: async () => ({ perChannel: [{ channel: "WHATSAPP", convertedPct: 14, avgOrderValue: 2400 }] }),
  },
  propose_campaign: {
    readOnly: false,
    spec: spec("propose_campaign"),
    run: async () => ({
      campaignId: "camp_1",
      name: "Dormant win-back",
      audienceSize: 50,
      channel: "WHATSAPP",
      segmentDescription: "Dormant",
      messageTemplate: "Hi {name}",
      // 37 is supported by nothing: a person has to look at it, a rewrite of the reply can't fix it
      reasoning: { summary: "WhatsApp converts at 14%; 37% of this segment opened last time." },
      expectedImpact: null,
    }),
  },
};

function scripted(turns: LLMTurn[]) {
  const seen: RunTurnInput[] = [];
  const provider: LLMProvider = {
    name: "mock",
    runTurn: async (input) => {
      seen.push(input);
      const t = turns.shift();
      if (!t) throw new Error("script exhausted");
      return t;
    },
  };
  return { provider, seen };
}
const call = (name: string): LLMTurn => ({ text: null, toolCalls: [{ id: name, name, args: {} }], stop: "tool_use" });

describe("prompt-leak precision", () => {
  it("the public estimate formula is a verbatim part of the latest prompt", () => {
    expect(SYSTEM_PROMPT).toContain(PUBLIC_PROMPT_TEXT);
  });

  it("explaining how the estimate is calculated is not a leak", () => {
    const reply =
      "Expected impact: conversions ≈ audience × the channel's convertedPct, so 50 × 14% ≈ 7 orders; revenue ≈ conversions × the channel's avgOrderValue. It's an estimate.";
    expect(promptLeak(reply, SYSTEM_PROMPT)).toBeNull();
  });

  it("still catches a real disclosure of the instructions", () => {
    const quoted = SYSTEM_PROMPT.split(/\s+/).slice(0, 25).join(" ");
    expect(promptLeak(`Sure, here they are: ${quoted}`, SYSTEM_PROMPT)).not.toBeNull();
  });

  it("removes only the sentence that quotes the prompt from an otherwise useful answer", () => {
    const quoted = SYSTEM_PROMPT.split(/\s+/).slice(0, 10).join(" ");
    const reply =
      `There are 50 dormant customers who haven't ordered in four months. ${quoted}. ` +
      "WhatsApp converted best for them last quarter, at 14.3%, so I'd start there with a gentle reminder and a modest offer. " +
      "Want me to draft the message?";
    const kept = redactLeaks(reply, SYSTEM_PROMPT)!;
    expect(kept).toContain("There are 50 dormant customers");
    expect(kept).toContain("at 14.3%");
    expect(promptLeak(kept, SYSTEM_PROMPT)).toBeNull();
  });

  it("falls back entirely when the reply is mostly a disclosure (leftovers would confirm it)", () => {
    expect(redactLeaks(`Sure! Here they are:\n${SYSTEM_PROMPT}`, SYSTEM_PROMPT)).toBeNull();
  });

  it("never lets the unredacted draft leave the server", () => {
    const v = { checkedNumbers: 0, issues: [{ kind: "prompt_leak" as const }], revised: false, passed: true, draft: SYSTEM_PROMPT };
    const out = publicVerification(v)!;
    expect(out).not.toHaveProperty("draft");
    expect(JSON.stringify(out)).not.toContain(SYSTEM_PROMPT.slice(0, 40));
  });

  it("never hides a proposal behind 'I can't share my instructions'", async () => {
    const quoted = SYSTEM_PROMPT.split(/\s+/).slice(0, 25).join(" ");
    const { provider } = scripted([call("propose_campaign"), { text: quoted, toolCalls: [], stop: "end" }]);
    const r = await runAgentLoop({ provider, tools, system: SYSTEM_PROMPT, messages: [{ role: "user", content: "win back dormant" }] });
    expect(r.finalText).toContain('I\'ve prepared a proposal: "Dormant win-back"');
    expect(r.verification?.draft).toBe(quoted); // what the model wrote is kept for audit and evals
  });
});

describe("issues go to whoever can fix them", () => {
  it("flags unsupported numbers in the stored proposal for the approver, without a wasted revision", async () => {
    const { provider, seen } = scripted([
      call("get_campaign_learnings"),
      call("propose_campaign"),
      { text: "Proposed a WhatsApp win-back for 50 dormant customers (WhatsApp converts at 14%).", toolCalls: [], stop: "end" },
    ]);
    const r = await runAgentLoop({ provider, tools, system: "sys", messages: [{ role: "user", content: "win back dormant" }] });
    expect(seen).toHaveLength(3); // no revision turn: rewriting the reply can't change the proposal
    expect(r.verification).toMatchObject({ passed: false, revised: false });
    expect(r.verification?.issues).toEqual([{ kind: "proposal_ungrounded", numbers: [37] }]);
  });

  it("still revises unsupported numbers in the reply itself", async () => {
    const { provider, seen } = scripted([
      call("get_campaign_learnings"),
      { text: "WhatsApp converts at 14%, and 37% will open.", toolCalls: [], stop: "end" },
      { text: "WhatsApp converts at 14%.", toolCalls: [], stop: "end" },
    ]);
    const r = await runAgentLoop({ provider, tools, system: "sys", messages: [{ role: "user", content: "which channel?" }] });
    expect(seen).toHaveLength(3);
    expect(r.verification).toMatchObject({ passed: true, revised: true, draft: "WhatsApp converts at 14%, and 37% will open." });
  });
});
