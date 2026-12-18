/**
 * Outcome memories, recorded by the system (not the model): which proposals this marketer
 * approved. The agent recalls them next time ("last time you approved WhatsApp for dormant
 * customers with 15% off"), which is how its proposals get closer to what the marketer actually wants.
 */
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { describeFilter, SegmentFilterSchema } from "@/lib/segment";
import { CHANNEL_LABEL } from "@/lib/display";
import { saveMemory } from "./memory";

export function approvalNote(c: { name: string; channel: keyof typeof CHANNEL_LABEL; offer: string | null; segment: string }): string {
  return `Approved “${c.name}”: ${CHANNEL_LABEL[c.channel]} to ${c.segment}${c.offer ? `, offer ${c.offer}` : ""}.`;
}

export async function recordApprovalMemory(campaignId: string, userId: string | null): Promise<void> {
  try {
    const c = await prisma.campaign.findUnique({
      where: { id: campaignId },
      select: { name: true, channel: true, offer: true, segmentSnapshotJson: true },
    });
    if (!c) return;
    const filter = SegmentFilterSchema.safeParse(c.segmentSnapshotJson);
    const segment = filter.success ? describeFilter(filter.data) : "a saved segment";
    const saved = await saveMemory({
      content: approvalNote({ name: c.name, channel: c.channel, offer: c.offer, segment }),
      kind: "outcome",
      ownerUserId: userId,
      source: "system",
      campaignId,
      importance: 2,
    });
    if (!saved.ok) logger.warn({ campaignId, rejected: saved.rejected }, "approval memory not recorded: content rejected");
  } catch (err) {
    logger.warn({ err, campaignId }, "could not record approval memory");
  }
}
