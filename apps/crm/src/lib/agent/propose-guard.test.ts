/**
 * propose_campaign's guardrails, enforced in code (not only in the prompt): no empty audience, and a
 * stored prediction must follow from the data. DB calls are mocked; the real check runs.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const created: unknown[] = [];
vi.mock("@/lib/segment", async (orig) => ({
  ...(await orig<typeof import("@/lib/segment")>()),
  previewSegment: vi.fn(async () => ({ count: 50, avgLtv: 12000, totalLtv: 600000, sample: [], personaBreakdown: [] })),
}));
vi.mock("@/lib/learnings-data", () => ({
  getCampaignLearnings: vi.fn(async () => ({ hasData: true, perChannel: [{ channel: "WhatsApp", convertedPct: 14, avgOrderValue: 3300 }] })),
}));
vi.mock("@/lib/campaigns", () => ({
  createCampaign: vi.fn(async (input: Record<string, unknown>) => {
    created.push(input);
    return { id: "c1", name: input.name, audienceSize: 50, channel: input.channel, status: "PROPOSED", messageTemplate: input.messageTemplate };
  }),
}));

import { executeTool } from "./execute-tool";
import { TOOLS } from "./tools";
import { previewSegment } from "@/lib/segment";

const args = (impact?: Record<string, number>) => ({
  name: "Win back",
  goal: "win back dormant",
  channel: "WHATSAPP",
  messageTemplate: "Hi {name}, {offer}",
  segmentFilters: { personas: ["DORMANT"] },
  reasoning: { summary: "WhatsApp converts best" },
  ...(impact && { expectedImpact: impact }),
});

describe("propose_campaign guardrails", () => {
  beforeEach(() => {
    created.length = 0;
  });

  it("accepts a prediction that follows from the data (50 × 14% ≈ 7; 7 × ₹3,300 ≈ ₹23,100)", async () => {
    const r = await executeTool(TOOLS, "propose_campaign", args({ expectedConversions: 7, expectedRevenue: 23100 }), { userId: "u1", requestId: "r1" });
    expect(r.ok).toBe(true);
    expect(created).toHaveLength(1);
  });

  it("rejects revenue computed from lifetime value, before anything is stored, with the formula to fix it", async () => {
    const r = await executeTool(TOOLS, "propose_campaign", args({ expectedConversions: 7, expectedRevenue: 90300 }), { userId: "u1", requestId: "r2" });
    expect(r).toMatchObject({ ok: false, errorKind: "invalid_arguments" });
    expect(JSON.stringify(r.result)).toMatch(/avgOrderValue/);
    expect(created).toHaveLength(0);
  });

  it("rejects an empty audience", async () => {
    vi.mocked(previewSegment).mockResolvedValueOnce({ count: 0, avgLtv: 0, totalLtv: 0, sample: [], personaBreakdown: [] });
    const r = await executeTool(TOOLS, "propose_campaign", args(), { userId: "u1", requestId: "r3" });
    expect(r).toMatchObject({ ok: false, errorKind: "invalid_arguments" });
    expect(created).toHaveLength(0);
  });
});
