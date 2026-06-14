/**
 * Assistant actions (Part 4) — a SMALL, TYPED set of safe affordances the page-aware assistant can
 * offer as buttons. PURE + unit-tested. Every action is a NAVIGATION or opens a form the human then
 * completes — there are NO destructive/auto-acting actions here, so the assistant can never fire,
 * delete, or mutate on its own. Intent → action mapping is deterministic (rule-based over this typed
 * set), so the assistant can't invent an action outside it; the LLM only writes the prose answer.
 */
export type AssistantActionId =
  | "add-customer"
  | "open-campaign-builder"
  | "propose-campaign"
  | "search-customers";

export type ActionIcon = "plus" | "send" | "sparkles" | "search";

export const ACTION_META: Record<AssistantActionId, { label: string; icon: ActionIcon }> = {
  "add-customer": { label: "Add customer", icon: "plus" },
  "open-campaign-builder": { label: "Open campaign builder", icon: "send" },
  "propose-campaign": { label: "Ask Loop to propose", icon: "sparkles" },
  "search-customers": { label: "Search customers", icon: "search" },
};

export type ResolvedAction = { id: AssistantActionId; label: string; icon: ActionIcon; href: string };

/** Strip the leading "find/search/show me…" so the rest can seed the customer search box. */
export function extractSearchQuery(question: string): string {
  return question
    .replace(/^\s*(can you\s+|please\s+)?(find|search( for)?|show( me)?|list|look up|who(\s+are|'s)?)\s+/i, "")
    .replace(/\?+\s*$/, "")
    .trim();
}

/** Deterministic intent → typed actions (max 2, most-specific first). Pure; safe set only. */
export function suggestActions(question: string): AssistantActionId[] {
  const q = question.toLowerCase();
  const out: AssistantActionId[] = [];
  const wantsCampaign = /\bcampaign|win[-\s]?back|promo|nudge|outreach\b/.test(q);

  if (/\b(add|create|new|register)\b[^.]*\bcustomer/.test(q)) out.push("add-customer");
  if (wantsCampaign && /\b(propose|suggest|recommend|draft|generate|ask loop)\b/.test(q)) out.push("propose-campaign");
  if (wantsCampaign && /\b(build|make|create|new|open|start|set up)\b/.test(q) && !out.includes("propose-campaign"))
    out.push("open-campaign-builder");
  if (/\b(find|search|show|list|look up|who|which|segment|filter)\b/.test(q) && /custom|vip|churn|dormant|buyer|spender|segment/.test(q))
    out.push("search-customers");

  return [...new Set(out)].slice(0, 2);
}

/** Resolve action ids → buttons with safe deep-link hrefs (navigations / form-opens only). */
export function resolveActions(ids: AssistantActionId[], question: string): ResolvedAction[] {
  return ids.map((id) => {
    const meta = ACTION_META[id];
    let href = "/";
    switch (id) {
      case "add-customer":
        href = "/customers?add=1";
        break;
      case "open-campaign-builder":
        href = "/campaigns/new";
        break;
      case "propose-campaign":
        href = `/loop?prompt=${encodeURIComponent(question)}`;
        break;
      case "search-customers":
        href = `/customers?search=${encodeURIComponent(extractSearchQuery(question))}`;
        break;
    }
    return { id, label: meta.label, icon: meta.icon, href };
  });
}
