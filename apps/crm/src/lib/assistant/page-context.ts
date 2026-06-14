/**
 * Page-aware assistant context (Item 9). `pageKeyFromPath` is PURE (unit-tested) — it maps the
 * current route to a context key. `getPageContext` then assembles COMPACT, REAL data for that page
 * by reusing existing loaders (analytics, scores, opportunities, triggers) — it does NOT fork them.
 * The assistant answers grounded in these facts and can deep-link to the suggested next actions, but
 * it never fires/deletes/mutates (read-only, human-in-the-loop — consistent with the core agent).
 */
import { prisma } from "@/lib/prisma";
import { inr } from "@/lib/utils";
import { PERSONA_LABEL } from "@/lib/display";
import { getInsights } from "@/lib/analytics";
import { getRiskSummary } from "@/lib/predict/score-data";
import { getOpportunities } from "@/lib/opportunities-data";
import { selectDashboardOpportunities } from "@/lib/opportunities";
import { getTriggers } from "@/lib/triggers/rules-data";
import { CREATIVE_LIBRARY } from "@/lib/content-studio/library";

export type PageKey =
  | "dashboard"
  | "customers"
  | "customer-detail"
  | "analytics"
  | "campaigns"
  | "campaign-new"
  | "campaign-detail"
  | "studio"
  | "loop"
  | "opportunities"
  | "general";

export type Suggestion = { label: string; href: string };
export type PageContext = { key: PageKey; title: string; facts: string[]; suggestions: Suggestion[] };

/** PURE: route → context key. Tested. Order matters (specific before generic). */
export function pageKeyFromPath(pathname: string): PageKey {
  const p = (pathname || "/").replace(/\/+$/, "") || "/";
  if (p === "/") return "dashboard";
  if (p === "/customers") return "customers";
  if (p.startsWith("/customers/")) return "customer-detail";
  if (p === "/analytics") return "analytics";
  if (p === "/campaigns/new") return "campaign-new";
  if (p === "/campaigns") return "campaigns";
  if (p.startsWith("/campaigns/")) return "campaign-detail";
  if (p.startsWith("/studio")) return "studio";
  if (p.startsWith("/loop")) return "loop";
  if (p.startsWith("/opportunities")) return "opportunities";
  return "general";
}

const S = {
  newCampaign: { label: "Start a campaign", href: "/campaigns/new" } as Suggestion,
  loopAgent: { label: "Ask the Loop agent", href: "/loop" } as Suggestion,
  customers: { label: "Browse customers", href: "/customers" } as Suggestion,
  atRisk: { label: "See at-risk VIPs", href: "/customers?risk=high" } as Suggestion,
  highIntent: { label: "See high-intent customers", href: "/customers?intent=high" } as Suggestion,
  analytics: { label: "Open analytics", href: "/analytics" } as Suggestion,
  campaigns: { label: "View campaigns", href: "/campaigns" } as Suggestion,
  studio: { label: "Open Content Studio", href: "/campaigns/new#content-studio" } as Suggestion,
};

export async function getPageContext(pathname: string): Promise<PageContext> {
  const key = pageKeyFromPath(pathname);
  switch (key) {
    case "dashboard":
      return dashboardContext();
    case "customers":
    case "customer-detail":
      return customersContext();
    case "analytics":
      return analyticsContext();
    case "campaigns":
    case "campaign-detail":
    case "campaign-new":
      return campaignsContext(key);
    case "studio":
      return studioContext();
    case "opportunities":
      return opportunitiesContext();
    case "loop":
    case "general":
    default:
      return generalContext(key);
  }
}

async function dashboardContext(): Promise<PageContext> {
  const [agg, total, risk, opps, triggers] = await Promise.all([
    prisma.customer.aggregate({ _sum: { ltv: true, totalOrders: true } }),
    prisma.customer.count(),
    getRiskSummary().catch(() => null),
    getOpportunities().catch(() => []),
    getTriggers().catch(() => []),
  ]);
  const facts = [
    `${total} customers · ${inr(agg._sum.ltv ?? 0)} total lifetime value · ${agg._sum.totalOrders ?? 0} orders.`,
  ];
  if (risk) facts.push(`${risk.atRiskVips} VIPs at high churn risk · ${risk.highIntent} high-intent customers.`);
  const topOpp = selectDashboardOpportunities(opps, 1)[0];
  if (topOpp) facts.push(`Top opportunity: ${topOpp.title} — ${topOpp.metricPrimary}, ${topOpp.metricSecondary}.`);
  if (triggers.length) facts.push(`${triggers.length} campaign suggestions Loop has prepared for your approval.`);
  return {
    key: "dashboard",
    title: "Dashboard",
    facts,
    suggestions: [S.atRisk, S.newCampaign, S.loopAgent],
  };
}

async function customersContext(): Promise<PageContext> {
  const [total, grouped, risk] = await Promise.all([
    prisma.customer.count(),
    prisma.customer.groupBy({ by: ["persona"], _count: true }),
    getRiskSummary().catch(() => null),
  ]);
  const personaBits = grouped
    .map((g) => `${g._count} ${PERSONA_LABEL[g.persona]}`)
    .join(", ");
  const facts = [`${total} customers — ${personaBits}.`];
  if (risk) facts.push(`${risk.atRiskVips} VIPs at high churn risk · ${risk.highIntent} high-intent.`);
  facts.push('Tags & predictive scores are derived live; you can search in plain English (e.g. "VIP customers at churn risk").');
  return { key: "customers", title: "Customers", facts, suggestions: [S.atRisk, S.highIntent, S.newCampaign] };
}

async function analyticsContext(): Promise<PageContext> {
  const insights = await getInsights().catch(() => null);
  if (!insights) return { key: "analytics", title: "Analytics", facts: ["Analytics data isn't available right now."], suggestions: [S.loopAgent] };
  const facts = [
    insights.headline,
    `Attributed revenue ${inr(insights.revenue.attributedRevenue)} of ${inr(insights.revenue.totalRevenue)} (${insights.revenue.attributedShare}% of total).`,
    `Overall funnel: ${insights.funnel.sent} sent → ${insights.funnel.converted} converted.`,
  ];
  return { key: "analytics", title: "Analytics", facts, suggestions: [S.loopAgent, S.newCampaign] };
}

async function campaignsContext(key: PageKey): Promise<PageContext> {
  const [byStatus, recent] = await Promise.all([
    prisma.campaign.groupBy({ by: ["status"], _count: true }),
    prisma.campaign.findMany({ orderBy: { createdAt: "desc" }, take: 3, select: { name: true, status: true, channel: true } }),
  ]);
  const statusBits = byStatus.map((s) => `${s._count} ${s.status.toLowerCase()}`).join(", ") || "no campaigns yet";
  const facts = [`Campaigns by status: ${statusBits}.`];
  if (recent.length) facts.push(`Most recent: ${recent.map((c) => `${c.name} (${c.status.toLowerCase()}, ${c.channel})`).join("; ")}.`);
  facts.push("Loop proposes campaigns with reasoning; you approve before anything fires.");
  return { key, title: "Campaigns", facts, suggestions: [S.newCampaign, S.loopAgent] };
}

async function studioContext(): Promise<PageContext> {
  return {
    key: "studio",
    title: "Content Studio",
    facts: [
      `Loop's creative library has ${CREATIVE_LIBRARY.length} on-brand assets.`,
      "Generate Text uses the live LLM; 'Personalize' weaves in real top categories & traits for the audience.",
      "Images are served from the curated library prototype (a real image model plugs in behind the same interface).",
    ],
    suggestions: [S.newCampaign, S.studio],
  };
}

async function opportunitiesContext(): Promise<PageContext> {
  const opps = await getOpportunities().catch(() => []);
  const open = opps.filter((o) => o.status === "open");
  const facts = [`${open.length} open opportunities of ${opps.length} tracked.`];
  if (open[0]) facts.push(`Highest-value: ${open[0].title} — ${open[0].metricPrimary}, ${open[0].metricSecondary}.`);
  return { key: "opportunities", title: "Opportunities", facts, suggestions: [S.loopAgent, S.newCampaign] };
}

function generalContext(key: PageKey): PageContext {
  return {
    key,
    title: key === "loop" ? "Loop agent" : "Loop",
    facts: [
      "Loop is StyleArc's marketing co-pilot: it understands customers, predicts churn & intent, proposes campaigns, and learns from results — you approve before anything sends.",
    ],
    suggestions: [S.loopAgent, S.newCampaign, S.customers],
  };
}
