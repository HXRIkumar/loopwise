/**
 * Who an MCP client acts as. MCP_USER_ID names a Loopwise user; that user's role decides the data
 * scope exactly as it does in the app: an EMPLOYEE's MCP session only sees and targets the
 * customers they own, an ADMIN sees everyone. Unset = unowned, admin-level (local/dev use only:
 * the HTTP endpoint additionally requires MCP_API_TOKEN).
 */
import { prisma } from "@/lib/prisma";
import type { ToolContext } from "@/lib/agent/tools";

export async function resolveMcpContext(requestId?: string): Promise<ToolContext> {
  const userId = process.env.MCP_USER_ID || null;
  if (!userId) return { userId: null, restrictToOwnerId: null, requestId };
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!user) throw new Error(`MCP_USER_ID "${userId}" is not a Loopwise user`);
  return { userId, restrictToOwnerId: user.role === "EMPLOYEE" ? userId : null, canWriteTeamMemory: user.role === "ADMIN", requestId };
}
