/**
 * Shared tool contracts (kept separate from the registry so tool modules can import them without a
 * circular dependency on tools.ts).
 */
import { z } from "zod";
import type { ToolSpec } from "@/lib/llm";

/** Who is calling a tool. `userId` owns anything the tool creates (null = unowned/admin-visible). */
export type ToolContext = {
  userId: string | null;
  /** Data scope: when set (an EMPLOYEE), audience tools only see customers this user owns. */
  restrictToOwnerId?: string | null;
  /** Correlates tool logs with the request / agent run that triggered them. */
  requestId?: string;
  /** Brand-wide ("team") memory is governance: only admins may write it. */
  canWriteTeamMemory?: boolean;
  /** The marketer's message this run answers (set by the loop; absent for direct MCP calls). */
  userText?: string;
};

export type Tool = {
  spec: ToolSpec;
  /** Side-effect profile, surfaced to MCP clients as tool annotations. */
  readOnly: boolean;
  run: (args: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>;
};

/**
 * The model sent arguments that don't match the schema. Unlike internal failures, the message is
 * safe and useful to show the model, so it can correct the call on its next turn.
 */
export class ToolInputError extends Error {
  constructor(readonly issues: Record<string, string[] | undefined>) {
    super(`invalid tool arguments: ${JSON.stringify(issues)}`);
    this.name = "ToolInputError";
  }
}

export function validate<T>(schema: z.ZodType<T>, args: unknown): T {
  const parsed = schema.safeParse(args);
  if (!parsed.success) {
    throw new ToolInputError(parsed.error.flatten().fieldErrors as Record<string, string[] | undefined>);
  }
  return parsed.data;
}
