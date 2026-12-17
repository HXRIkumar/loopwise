import { prisma } from "@/lib/prisma";
import {
  SegmentFilterSchema,
  buildCustomerWhere,
  previewSegment,
  type SegmentFilter,
} from "@/lib/segment";
import { renderMessage } from "@/lib/render";
import { sendBatchToChannel, wakeChannel, type ChannelSend } from "@/lib/channel";
import { PERSONA_LABEL } from "@/lib/display";
import { Prisma, type Channel } from "@prisma/client";

export type CreateCampaignInput = {
  name: string;
  goal: string;
  filter: SegmentFilter;
  messageTemplate: string;
  offer?: string | null;
  channel: Channel;
  expectedImpact?: Prisma.InputJsonValue;
  reasoning?: Prisma.InputJsonValue;
  ownerId?: string | null; // Part C: the creating user owns the campaign (builder + agent both pass it)
};

/** Create a campaign in PROPOSED state. Used by the manual form AND the agent's propose tool. */
export async function createCampaign(input: CreateCampaignInput) {
  const filter = SegmentFilterSchema.parse(input.filter);
  const { count } = await previewSegment(filter);

  const data = {
    name: input.name,
    goal: input.goal,
    segmentSnapshotJson: filter as Prisma.InputJsonValue,
    audienceSize: count,
    messageTemplate: input.messageTemplate,
    offer: input.offer ?? null,
    channel: input.channel,
    expectedImpactJson: input.expectedImpact ?? undefined,
    reasoningJson: input.reasoning ?? undefined,
    status: "PROPOSED" as const,
  };
  try {
    return await prisma.campaign.create({ data: { ...data, ownerId: input.ownerId ?? null } });
  } catch (e) {
    // Pre-migration fallback: ownerId column not applied yet → create without it.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2022") {
      return await prisma.campaign.create({ data });
    }
    throw e;
  }
}

export type FireResult =
  | { ok: false; code: "NOT_FOUND" | "NOT_FIREABLE" | "EMPTY_AUDIENCE" | "DISPATCH_FAILED" }
  | { ok: true; fired: number };

/** A claim older than this is treated as abandoned (the process died mid-dispatch) and re-claimable. */
export const DISPATCH_CLAIM_TTL_MS = 10 * 60 * 1000;

type ClaimedComm = { id: string; customerId: string; channel: Channel; renderedMessage: string };

/**
 * Fire a campaign — idempotent and safe under concurrency.
 *
 * Fireable when APPROVED (first fire) or SENDING (resume a dispatch that didn't complete, e.g. the
 * channel service was cold-starting). Two mechanisms make double-sends impossible:
 *   1. Rows are created under a row lock on the campaign (SELECT … FOR UPDATE), so two concurrent
 *      fires can't both see "no communications yet" and both create a full audience.
 *   2. Dispatch is an atomic CLAIM: UPDATE … SET dispatchedAt = now() … RETURNING hands each QUEUED
 *      communication to exactly one fire. A failed dispatch releases its claim so a re-fire retries;
 *      a claim abandoned by a crash expires after DISPATCH_CLAIM_TTL_MS.
 * The campaign flips to SENDING only after the channel service accepts the batch, so a failed
 * dispatch leaves it APPROVED and re-fireable (no stuck state).
 */
export async function fireCampaign(campaignId: string): Promise<FireResult> {
  const prepared = await prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string; status: string }[]>`
      SELECT id, status FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
    if (locked.length === 0) return { ok: false as const, code: "NOT_FOUND" as const };
    if (locked[0].status !== "APPROVED" && locked[0].status !== "SENDING") {
      return { ok: false as const, code: "NOT_FIREABLE" as const }; // PROPOSED must be approved; COMPLETED/FAILED are done
    }
    const existing = await tx.communication.count({ where: { campaignId } });
    if (existing > 0) return { ok: true as const };

    // First fire: resolve the audience fresh from the stored filter and create the rows once.
    const campaign = await tx.campaign.findUniqueOrThrow({ where: { id: campaignId } });
    const filter = SegmentFilterSchema.parse(campaign.segmentSnapshotJson);
    const audience = await tx.customer.findMany({
      where: buildCustomerWhere(filter),
      select: { id: true, name: true, persona: true },
    });
    if (audience.length === 0) return { ok: false as const, code: "EMPTY_AUDIENCE" as const };
    await tx.communication.createMany({
      data: audience.map((cust) => ({
        campaignId,
        customerId: cust.id,
        channel: campaign.channel,
        renderedMessage: renderMessage(campaign.messageTemplate, {
          name: cust.name,
          persona: PERSONA_LABEL[cust.persona],
          offer: campaign.offer,
        }),
      })),
    });
    return { ok: true as const };
  });
  if (!prepared.ok) return prepared;

  // Atomically claim the QUEUED rows nobody is dispatching (or whose claim went stale).
  const staleBefore = new Date(Date.now() - DISPATCH_CLAIM_TTL_MS);
  const claimed = await prisma.$queryRaw<ClaimedComm[]>`
    UPDATE "Communication" SET "dispatchedAt" = now()
    WHERE "campaignId" = ${campaignId} AND status = 'QUEUED'
      AND ("dispatchedAt" IS NULL OR "dispatchedAt" < ${staleBefore})
    RETURNING id, "customerId", channel, "renderedMessage"`;

  if (claimed.length > 0) {
    const release = () =>
      prisma.communication.updateMany({ where: { id: { in: claimed.map((c) => c.id) } }, data: { dispatchedAt: null } });
    const contacts = await prisma.customer.findMany({
      where: { id: { in: [...new Set(claimed.map((c) => c.customerId))] } },
      select: { id: true, email: true, phone: true },
    });
    const byId = new Map(contacts.map((c) => [c.id, c]));
    const sends: ChannelSend[] = claimed.map((comm) => {
      const c = byId.get(comm.customerId)!;
      return {
        communicationId: comm.id,
        recipient: comm.channel === "EMAIL" ? c.email : c.phone,
        message: comm.renderedMessage,
        channel: comm.channel,
      };
    });

    // wake a possibly-cold channel service, then dispatch resiliently. On failure the claim is
    // released and the campaign stays APPROVED, so re-firing retries exactly these rows.
    const awake = await wakeChannel();
    if (!awake) {
      await release();
      return { ok: false, code: "DISPATCH_FAILED" };
    }
    try {
      await sendBatchToChannel(sends);
    } catch {
      await release();
      return { ok: false, code: "DISPATCH_FAILED" };
    }
  }

  // Dispatch accepted (or nothing left to send) → mark SENDING so the receipt loop can complete it.
  await prisma.campaign.updateMany({ where: { id: campaignId, status: { in: ["APPROVED", "SENDING"] } }, data: { status: "SENDING" } });
  return { ok: true, fired: claimed.length };
}

/** PROPOSED → APPROVED (the human-in-the-loop guardrail). */
export async function approveCampaign(campaignId: string): Promise<boolean> {
  const res = await prisma.campaign.updateMany({
    where: { id: campaignId, status: "PROPOSED" },
    data: { status: "APPROVED" },
  });
  return res.count > 0;
}
