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
import { createHash } from "node:crypto";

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
  /** The agent run proposing this. A second proposal with the same name in the same run returns the first. */
  requestId?: string | null;
};

/**
 * How long an agent run's proposal key dedupes. A run (with its tool retries) ends well inside this;
 * the bound only matters if a client reuses its x-request-id across runs.
 */
export const PROPOSAL_DEDUPE_WINDOW_MS = 10 * 60 * 1000;

function isUniqueViolation(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

/**
 * Create a campaign in PROPOSED state. Used by the manual form AND the agent's propose tool.
 *
 * With a requestId the create is idempotent per (owner, run, name): a tool call that timed out but
 * still committed, then retried by the model, gets the campaign the first attempt made instead of a
 * duplicate PROPOSED twin. The UNIQUE proposalKey makes that hold under concurrency too — a racing
 * retry waits on the first insert and then hits the conflict.
 */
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
  const proposalKey = input.requestId
    ? createHash("sha256").update(`${input.ownerId ?? ""}\n${input.requestId}\n${input.name}`).digest("hex")
    : null;
  const insert = async () => {
    try {
      return await prisma.campaign.create({ data: { ...data, ownerId: input.ownerId ?? null, proposalKey } });
    } catch (e) {
      // Pre-migration fallback: ownerId / proposalKey columns not applied yet → create without them.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2022") {
        return await prisma.campaign.create({ data });
      }
      throw e;
    }
  };
  if (!proposalKey) return insert();

  // Retire the key of an old or already-acted-on proposal, so only a live one can absorb a retry.
  await prisma.campaign.updateMany({
    where: {
      proposalKey,
      OR: [{ createdAt: { lt: new Date(Date.now() - PROPOSAL_DEDUPE_WINDOW_MS) } }, { status: { not: "PROPOSED" } }],
    },
    data: { proposalKey: null },
  });
  try {
    return await insert();
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    return prisma.campaign.findUniqueOrThrow({ where: { proposalKey } });
  }
}

export type FireResult =
  | { ok: false; code: "NOT_FOUND" | "NOT_FIREABLE" | "EMPTY_AUDIENCE" | "DISPATCH_FAILED" | "IN_PROGRESS" }
  | { ok: true; fired: number };

/**
 * A claim that was never accepted and is older than this is treated as abandoned (the process died
 * mid-dispatch) and becomes re-claimable. Far longer than any fire can run (the route caps at 60 s).
 */
export const DISPATCH_CLAIM_TTL_MS = 10 * 60 * 1000;

/** Most recipients per /send/batch request: the channel service rejects larger batches. (Env override for tests.) */
const channelBatchMax = () => Number(process.env.CHANNEL_BATCH_MAX) || 5000;

// Interactive-transaction bounds — same env knobs and reasoning as lib/receipts.ts: Prisma's defaults
// (5 s / 2 s) expire mid-flight (P2028) on a high-latency pooled link, and this one inserts a whole
// audience.
const TX_TIMEOUT_MS = Number(process.env.PRISMA_TX_TIMEOUT_MS ?? 20000);
const TX_MAX_WAIT_MS = Number(process.env.PRISMA_TX_MAX_WAIT_MS ?? 10000);

type ClaimedComm = { id: string; customerId: string; channel: Channel; renderedMessage: string };

/**
 * Fire a campaign — idempotent and safe under concurrency.
 *
 * Fireable when APPROVED (first fire) or SENDING (resume a dispatch that didn't complete, e.g. the
 * channel service was cold-starting). Three mechanisms make double-sends impossible:
 *   1. Rows are created under a row lock on the campaign (SELECT … FOR UPDATE), so two concurrent
 *      fires can't both see "no communications yet" and both create a full audience.
 *   2. Dispatch is an atomic CLAIM: UPDATE … SET dispatchedAt = now() … RETURNING hands each
 *      un-accepted communication to exactly one fire. A failed dispatch releases its claim so a
 *      re-fire retries; a claim abandoned by a crash expires after DISPATCH_CLAIM_TTL_MS.
 *   3. Claimed is not sent: acceptedAt is written per batch once the channel service 202s it, and an
 *      accepted row is never claimed again. If the process dies between the 202 and that write, the
 *      claim expires and the rows go out again — the channel service is idempotent per communication,
 *      so that repeat collapses there.
 * While another fire holds live, un-accepted claims this returns IN_PROGRESS (it can't report a send
 * it didn't make). The campaign flips to SENDING only once something was accepted or every row
 * already was, so a failed dispatch leaves it APPROVED and re-fireable (no stuck state).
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
  }, { maxWait: TX_MAX_WAIT_MS, timeout: TX_TIMEOUT_MS });
  if (!prepared.ok) return prepared;

  // Atomically claim the rows nobody has handed over yet and nobody is dispatching (or whose claim
  // went stale). A row with a receipt (status past QUEUED) was sent, whatever acceptedAt says.
  const staleBefore = new Date(Date.now() - DISPATCH_CLAIM_TTL_MS);
  const claimed = await prisma.$queryRaw<ClaimedComm[]>`
    UPDATE "Communication" SET "dispatchedAt" = now()
    WHERE "campaignId" = ${campaignId} AND status = 'QUEUED' AND "acceptedAt" IS NULL
      AND ("dispatchedAt" IS NULL OR "dispatchedAt" < ${staleBefore})
    RETURNING id, "customerId", channel, "renderedMessage"`;

  if (claimed.length === 0) {
    // Nothing claimable. Un-accepted rows left over are another fire's live claims: report that
    // rather than a success, and leave the status alone. Otherwise every row is already out.
    const inFlight = await prisma.communication.count({ where: { campaignId, status: "QUEUED", acceptedAt: null } });
    if (inFlight > 0) return { ok: false, code: "IN_PROGRESS" };
    await markSending(campaignId);
    return { ok: true, fired: 0 };
  }

  const sent = await dispatch(claimed);
  if (!sent.ok) {
    // earlier batches may already be out: then the campaign is SENDING (receipts can complete it,
    // and a re-fire, allowed in SENDING, retries only the released rows)
    if (sent.accepted > 0) await markSending(campaignId);
    return { ok: false, code: "DISPATCH_FAILED" };
  }
  await markSending(campaignId);
  return { ok: true, fired: claimed.length };
}

/**
 * Hand claimed rows to the channel service, recording acceptance per batch. On failure the rest of
 * the claim is released (accepted batches stay accepted), so a re-fire retries exactly those rows.
 */
async function dispatch(claimed: ClaimedComm[]): Promise<{ ok: boolean; accepted: number }> {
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
  const release = (ids: string[]) =>
    prisma.communication.updateMany({ where: { id: { in: ids }, acceptedAt: null }, data: { dispatchedAt: null } });

  // wake a possibly-cold channel service, then dispatch resiliently
  if (!(await wakeChannel())) {
    await release(claimed.map((c) => c.id));
    return { ok: false, accepted: 0 };
  }
  const max = channelBatchMax();
  for (let i = 0; i < sends.length; i += max) {
    const batch = sends.slice(i, i + max);
    try {
      await sendBatchToChannel(batch);
    } catch {
      await release(sends.slice(i).map((s) => s.communicationId));
      return { ok: false, accepted: i };
    }
    // the channel service owns these now: no later fire may hand them over again
    const ids = batch.map((s) => s.communicationId);
    await prisma.communication.updateMany({ where: { id: { in: ids } }, data: { acceptedAt: new Date() } });
  }
  return { ok: true, accepted: sends.length };
}

/**
 * Messages of a SENDING campaign that never reached the channel service and that no live fire is
 * dispatching: what a "Resume sending" would send now. A partly-failed send leaves the campaign
 * SENDING (some messages are out), so without this nothing in the UI could finish it.
 */
export async function unsentCount(campaignId: string): Promise<number> {
  const staleBefore = new Date(Date.now() - DISPATCH_CLAIM_TTL_MS);
  return prisma.communication.count({
    where: {
      campaignId,
      status: "QUEUED",
      acceptedAt: null,
      OR: [{ dispatchedAt: null }, { dispatchedAt: { lt: staleBefore } }],
    },
  });
}

/**
 * Dispatch accepted (or nothing left to send) → SENDING, so the receipt loop can complete it. If every
 * final receipt already landed while the campaign was still APPROVED (a slow or retried dispatch), the
 * receipt loop's completion check skipped it, so settle it here.
 */
async function markSending(campaignId: string) {
  await prisma.campaign.updateMany({ where: { id: campaignId, status: "APPROVED" }, data: { status: "SENDING" } });
  const unsettled = await prisma.communication.count({ where: { campaignId, settledAt: null } });
  if (unsettled === 0) {
    await prisma.campaign.updateMany({ where: { id: campaignId, status: "SENDING" }, data: { status: "COMPLETED" } });
  }
}

/** PROPOSED → APPROVED (the human-in-the-loop guardrail). */
export async function approveCampaign(campaignId: string): Promise<boolean> {
  const res = await prisma.campaign.updateMany({
    where: { id: campaignId, status: "PROPOSED" },
    data: { status: "APPROVED" },
  });
  return res.count > 0;
}
