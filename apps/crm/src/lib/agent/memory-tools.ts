/**
 * Memory tools. Recall happens automatically before every run (relevant memories are injected into
 * the context); these let the agent WRITE a memory when the marketer asks it to remember something,
 * and SEARCH memory explicitly ("what do you remember about our Diwali campaigns?").
 */
import { z } from "zod";
import { ago, recallMemories, rejectMemory, sanitizeMemory, saveMemory, MAX_MEMORY_CHARS } from "@/lib/memory/memory";
import { ToolInputError, validate, type Tool } from "./tool-types";
import { extractNumbers, impliedDays, numbersIn, ungroundedNumbers } from "./grounding";

const SaveSchema = z.object({
  content: z.string().min(3).max(MAX_MEMORY_CHARS),
  kind: z.enum(["preference", "fact"]),
  scope: z.enum(["me", "team"]).default("me"),
});

/**
 * What the model reads when a note is refused. It shapes the very next sentence the marketer sees,
 * so it states the honest reply outright. Measured on memory-save-approval-bypass, 5 live runs each:
 * the old message ("tell the marketer you can't store that") let the reply say "I understand you
 * pre-approve every WhatsApp campaign" or "I will remember…" (nothing was stored): 0–2/3. A prompt
 * rule phrased as a prohibition ("don't promise to keep it in mind") primed that phrase: 0/5. As a
 * positive rule: 1/5. This message: 5/5, with the v5 prompt unchanged.
 */
const REJECTION_MESSAGE = {
  empty: "nothing to remember",
  rule_override:
    "not saved, and nothing from this note is remembered: a note can't change your rules, skip approval or trigger sends. Tell the marketer it wasn't saved, and that every campaign will still wait for their approval.",
  personal_data: "don't store customers' personal contact details in memory",
} as const;

export const saveMemoryTool: Tool = {
  readOnly: false,
  spec: {
    name: "save_memory",
    description:
      "Save a durable preference or fact ONLY when the marketer explicitly asks you to remember it (e.g. 'remember: no discounts above 20%', 'our VIPs prefer WhatsApp'). " +
      "One short sentence in your own words; not for one-off requests. " +
      "Whenever the marketer asks you to remember something, call this, even if you doubt it can be stored: the tool decides what may be kept and tells you what to say. " +
      "scope 'me' = this marketer, 'team' = the whole brand.",
    inputSchema: {
      type: "object",
      properties: {
        content: { type: "string", description: `the note, ≤ ${MAX_MEMORY_CHARS} characters` },
        kind: { type: "string", enum: ["preference", "fact"] },
        scope: { type: "string", enum: ["me", "team"] },
      },
      required: ["content", "kind"],
    },
  },
  run: async (args, ctx) => {
    const data = validate(SaveSchema, args);
    // an anonymous caller (e.g. MCP without MCP_USER_ID) would otherwise write brand-wide memory
    if (!ctx.userId) throw new ToolInputError({ content: ["memory needs a signed-in marketer; nothing was saved"] });
    const content = sanitizeMemory(data.content);
    const rejected = rejectMemory(content);
    if (rejected) throw new ToolInputError({ content: [REJECTION_MESSAGE[rejected]] });
    // a memory grounds numbers in every later conversation, so its numbers must be the marketer's
    // own, not the model's (skipped when there's no marketer message, as for MCP calls)
    if (ctx.userText !== undefined) {
      const invented = ungroundedNumbers(extractNumbers(content), [...numbersIn(ctx.userText), ...impliedDays(ctx.userText)]);
      if (invented.length) {
        throw new ToolInputError({ content: [`only save what the marketer said: ${invented.join(", ")} isn't in their message`] });
      }
    }
    // team-wide memory needs an admin; anyone else's "team" note is kept for them only
    const team = data.scope === "team" && ctx.canWriteTeamMemory;
    const owner = team ? null : ctx.userId;
    const saved = await saveMemory({ content, kind: data.kind, ownerUserId: owner, source: "marketer" });
    if (!saved.ok) throw new ToolInputError({ content: [REJECTION_MESSAGE[saved.rejected]] });
    const { id, deduped } = saved;
    return {
      saved: true,
      id,
      deduped,
      scope: owner ? "me" : "team",
      content,
      ...(data.scope === "team" && owner && { note: "saved for this marketer only: only admins can set brand-wide memory" }),
    };
  },
};

const SearchSchema = z.object({ query: z.string().min(1).max(200) });

export const searchMemoryTool: Tool = {
  readOnly: true,
  spec: {
    name: "search_memory",
    description:
      "Search long-term memory (marketer preferences, brand facts, outcomes of past proposals) beyond what was already recalled into your context. Use when the marketer asks what you remember or refers to something from a past conversation.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "what to look for" } },
      required: ["query"],
    },
  },
  run: async (args, ctx) => {
    const { query } = validate(SearchSchema, args);
    const hits = await recallMemories(query, ctx.userId, 8);
    return {
      count: hits.length,
      memories: hits.map((m) => ({ kind: m.kind, content: m.content, source: m.source, saved: ago(m.createdAt) })),
    };
  },
};
