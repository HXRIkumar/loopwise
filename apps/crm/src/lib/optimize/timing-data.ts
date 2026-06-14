/**
 * Send-time optimization — DB loader. Pulls the real engagement-event timestamps (the same
 * CommunicationEvent log analytics/reducer use) and hands them to the pure bestSendWindow().
 * Optionally scoped to a persona, so the builder can show a persona-specific window.
 */
import type { Persona } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { bestSendWindow, type SendWindow } from "@/lib/optimize/timing";

// Engagement = a customer DID something (not just QUEUED/SENT/DELIVERED/FAILED).
const ENGAGEMENT = ["OPENED", "READ", "CLICKED", "CONVERTED"] as const;

export async function getSendWindow(persona?: Persona): Promise<SendWindow> {
  const events = await prisma.communicationEvent.findMany({
    where: {
      type: { in: [...ENGAGEMENT] },
      ...(persona ? { communication: { customer: { persona } } } : {}),
    },
    select: { occurredAt: true },
    take: 5000,
  });
  return bestSendWindow(events);
}
