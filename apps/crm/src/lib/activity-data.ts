/**
 * Real Loop activity for the GitHub-style calendar (C3): communications sent per day over the last
 * year, as `{ date, count }[]`. Honest — it's the actual delivery cadence from the DB (no fabricated
 * activity). If the live DB is unreachable the caller catches and renders an empty (all-quiet) grid;
 * flag "needs live-DB verification" in BUILD-LOG.
 */
import { prisma } from "@/lib/prisma";

export type ActivityDay = { date: string; count: number };

const DAY_MS = 86_400_000;

export async function getDeliveryActivity(): Promise<ActivityDay[]> {
  const since = new Date(Date.now() - 365 * DAY_MS);
  const comms = await prisma.communication.findMany({
    where: { createdAt: { gte: since } },
    select: { createdAt: true },
  });

  const byDay = new Map<string, number>();
  for (const c of comms) {
    const key = c.createdAt.toISOString().slice(0, 10); // YYYY-MM-DD
    byDay.set(key, (byDay.get(key) ?? 0) + 1);
  }
  return [...byDay.entries()].map(([date, count]) => ({ date, count }));
}
