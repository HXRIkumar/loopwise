import { NextResponse } from "next/server";
import { z } from "zod";
import { getProvider } from "@/lib/llm";
import { deriveTags, DERIVED_TAG_SLUGS } from "@/lib/tags/pipeline";
import { scoreCustomer } from "@/lib/predict/score";
import { cohortAvgLtv } from "@/lib/predict/score-data";
import { loadCustomers } from "@/lib/customers/load";
import { getSession } from "@/lib/session";
import { getDataScope, scopeFilter } from "@/lib/scope";
import {
  applySearchFilter,
  describeSearchFilter,
  isEmptyFilter,
  SearchFilterSchema,
  type SearchableCustomer,
  type SearchFilter,
} from "@/lib/search/filter";
import { apiRoute } from "@/lib/http/api";

// Semantic customer search (Item 6): the LLM translates a natural-language query into a STRICT JSON
// filter (SearchFilterSchema); the matching is the deterministic, unit-tested applySearchFilter over
// REAL customers + their derived tags/scores. No vector DB — results are always real customers, and
// the interpreted filter is returned for transparency. On any LLM/parse failure → substring fallback.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const Body = z.object({ query: z.string().trim().min(1).max(200) });
const MAX_RESULTS = 200;
const DAY_MS = 86_400_000;

const TAG_VOCAB = [...DERIVED_TAG_SLUGS].sort();

const SYSTEM = [
  "You convert a marketer's natural-language request about StyleArc CUSTOMERS into a JSON filter.",
  "Output ONLY a JSON object — no prose, no markdown, no code fences. Omit any field you don't need.",
  "Schema (all optional):",
  "{ personas?: (HIGH_SPENDER|DORMANT|NEW|DISCOUNT_HUNTER|BRAND_LOYAL)[],",
  `  tagsAll?: string[], tagsAny?: string[],  // tags from: ${TAG_VOCAB.join(", ")}`,
  "  minLtv?: number, maxLtv?: number,        // whole rupees",
  "  inactiveDays?: number,                   // days since last order is at least this",
  "  orderCountEq?: number,                   // exact number of orders (e.g. 1 = 'bought once')",
  "  churnBand?: low|medium|high, minPurchaseLikelihood?: number (0..1) }",
  "Map intent: 'at churn risk'/'about to lapse' → churnBand:high; 'likely to buy'/'high intent' →",
  "minPurchaseLikelihood:0.6; 'dormant'/'inactive' → inactiveDays (e.g. 90); 'VIP'/'high value' →",
  "tagsAny:[vip] or minLtv; 'bought once' → orderCountEq:1. Prefer tags/scores over raw numbers.",
  'Example — "dormant high spenders who only bought once": {"personas":["HIGH_SPENDER"],"inactiveDays":90,"orderCountEq":1}',
  'Example — "VIP customers at churn risk": {"tagsAny":["vip"],"churnBand":"high"}',
].join("\n");

function extractJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf("{");
    const b = t.lastIndexOf("}");
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(t.slice(a, b + 1));
      } catch {
        /* fall through */
      }
    }
    return null;
  }
}

async function handlePOST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid query" }, { status: 400 });
  const query = parsed.data.query;

  // Real customers, scoped to the session (admin = all; employee = own, once ownership lands in Part C),
  // then in-memory tags & scores.
  const scope = getDataScope(await getSession());
  const customers = scopeFilter(scope, await loadCustomers({}));
  const avg = cohortAvgLtv(customers);
  const now = Date.now();

  const searchable: SearchableCustomer[] = [];
  const rowById = new Map<string, ReturnType<typeof toRow>>();
  for (const c of customers) {
    const s = scoreCustomer(c, { cohortAvgLtv: avg });
    const tags = deriveTags(c);
    searchable.push({
      id: c.id,
      persona: c.persona,
      ltv: c.ltv,
      totalOrders: c.totalOrders,
      daysSinceOrder: c.lastOrderDate ? Math.round((now - c.lastOrderDate.getTime()) / DAY_MS) : null,
      tags,
      churnBand: s.churnBand,
      churnRisk: s.churnRisk,
      purchaseLikelihood: s.purchaseLikelihood,
    });
    rowById.set(c.id, toRow(c, tags));
  }

  // Ask the LLM for a structured filter; validate strictly.
  let filter: SearchFilter | null = null;
  let llmError = false;
  try {
    const turn = await getProvider().runTurn({
      system: SYSTEM,
      messages: [{ role: "user", content: query }],
      tools: [],
    });
    const obj = extractJson(turn.text ?? "");
    const v = SearchFilterSchema.safeParse(obj);
    if (v.success && !isEmptyFilter(v.data)) filter = v.data;
  } catch {
    llmError = true;
  }

  if (filter) {
    const matched = applySearchFilter(searchable, filter).slice(0, MAX_RESULTS);
    return NextResponse.json({
      mode: "structured",
      interpreted: describeSearchFilter(filter),
      filter,
      total: matched.length,
      results: matched.map((m) => rowById.get(m.id)).filter(Boolean),
    });
  }

  // Fallback: plain substring over name / email / tags (no fabrication, always real rows).
  const q = query.toLowerCase();
  const hits = searchable.filter((s) => {
    const r = rowById.get(s.id)!;
    return (
      r.name.toLowerCase().includes(q) ||
      r.email.toLowerCase().includes(q) ||
      s.tags.some((t) => t.includes(q))
    );
  });
  return NextResponse.json({
    mode: "fallback",
    interpreted: llmError
      ? `couldn't reach the model — showing text matches for "${query}"`
      : `no structured filter matched — showing text matches for "${query}"`,
    filter: {},
    total: hits.length,
    results: hits.slice(0, MAX_RESULTS).map((m) => rowById.get(m.id)).filter(Boolean),
  });
}

function toRow(
  c: { id: string; name: string; email: string; persona: SearchableCustomer["persona"]; ltv: number; totalOrders: number; lastOrderDate: Date | null; preferredChannel: import("@prisma/client").Channel },
  tags: string[]
) {
  return {
    id: c.id,
    name: c.name,
    email: c.email,
    persona: c.persona,
    ltv: c.ltv,
    totalOrders: c.totalOrders,
    lastOrderDate: c.lastOrderDate ? c.lastOrderDate.toISOString() : null,
    preferredChannel: c.preferredChannel,
    tags,
  };
}

export const POST = apiRoute(handlePOST);
