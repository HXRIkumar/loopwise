/**
 * Per-user guardrails on the agent endpoint, read straight from the AgentRun ledger (every run
 * already stores its cost and timestamp, so no new infrastructure):
 *
 *   - burst limit: at most AGENT_RATE_LIMIT_PER_MIN runs per user per minute (default 10)
 *   - daily budget: at most AGENT_DAILY_BUDGET_USD of model spend per user per UTC day (default $1)
 *
 * A model-backed endpoint without these is an open tab on the company card. Checked before the run
 * starts; a run in flight is never cut off. Unauthenticated callers can't reach the route at all.
 */
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";

export type LimitDecision =
  | { ok: true }
  | { ok: false; code: "agent_rate_limited" | "agent_daily_budget_exceeded"; message: string; retryAfterSeconds: number };

export function limitsFromEnv() {
  return {
    perMinute: Number(process.env.AGENT_RATE_LIMIT_PER_MIN ?? 10),
    dailyBudgetUsd: Number(process.env.AGENT_DAILY_BUDGET_USD ?? 1),
  };
}

export async function checkAgentLimits(userId: string | null, now = new Date(), limits = limitsFromEnv()): Promise<LimitDecision> {
  if (!userId) return { ok: true }; // only signed-in users reach the route; service/eval callers aren't metered here
  try {
    const minuteAgo = new Date(now.getTime() - 60_000);
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const [recent, spend] = await Promise.all([
      prisma.agentRun.count({ where: { userId, createdAt: { gte: minuteAgo } } }),
      prisma.agentRun.aggregate({ where: { userId, createdAt: { gte: dayStart } }, _sum: { costUsd: true } }),
    ]);
    if (recent >= limits.perMinute) {
      return {
        ok: false,
        code: "agent_rate_limited",
        message: `You've asked Loop ${recent} times in the last minute — give it a moment and try again.`,
        retryAfterSeconds: 60,
      };
    }
    const spent = spend._sum.costUsd ?? 0;
    if (spent >= limits.dailyBudgetUsd) {
      const tomorrow = new Date(dayStart.getTime() + 86_400_000);
      return {
        ok: false,
        code: "agent_daily_budget_exceeded",
        message: `You've used today's AI budget ($${spent.toFixed(2)} of $${limits.dailyBudgetUsd.toFixed(2)}). It resets at midnight UTC; an admin can raise AGENT_DAILY_BUDGET_USD.`,
        retryAfterSeconds: Math.ceil((tomorrow.getTime() - now.getTime()) / 1000),
      };
    }
    return { ok: true };
  } catch (err) {
    // the ledger columns may not exist before migration: fail open rather than lock everyone out
    logger.warn({ err }, "agent limit check failed; allowing the run");
    return { ok: true };
  }
}
