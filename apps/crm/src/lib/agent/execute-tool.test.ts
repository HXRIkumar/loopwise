import { describe, it, expect } from "vitest";
import { z } from "zod";
import { executeTool } from "./execute-tool";
import { validate, type Tool } from "./tools";

const spec = (name: string) => ({ name, description: name, inputSchema: { type: "object", properties: {} } });

const tools: Record<string, Tool> = {
  echo: { readOnly: true, spec: spec("echo"), run: async (args, ctx) => ({ args, userId: ctx.userId }) },
  strict: {
    readOnly: true,
    spec: spec("strict"),
    run: async (args) => validate(z.object({ days: z.number().int().positive() }), args),
  },
  leaky: {
    readOnly: true,
    spec: spec("leaky"),
    run: async () => {
      throw new Error("Error querying the database: FATAL: tenant/user postgres.abc not found at 10.0.0.12:6543");
    },
  },
  slow: { readOnly: true, spec: spec("slow"), run: () => new Promise((r) => setTimeout(() => r("late"), 200)) },
};

const ctx = { userId: "user_1", requestId: "req_1" };

describe("executeTool", () => {
  it("passes args and the caller context to the tool", async () => {
    const r = await executeTool(tools, "echo", { a: 1 }, ctx);
    expect(r.ok).toBe(true);
    expect(r.result).toEqual({ args: { a: 1 }, userId: "user_1" });
    expect(r.ms).toBeGreaterThanOrEqual(0);
  });

  it("tells the model which tools exist when it calls an unknown one", async () => {
    const r = await executeTool(tools, "delete_everything", {}, ctx);
    expect(r).toMatchObject({ ok: false, errorKind: "unknown_tool" });
    expect(JSON.stringify(r.result)).toContain("echo");
  });

  it("returns field-level validation issues so the model can fix its call", async () => {
    const r = await executeTool(tools, "strict", { days: -3 }, ctx);
    expect(r).toMatchObject({ ok: false, errorKind: "invalid_arguments" });
    expect((r.result as { issues: Record<string, unknown> }).issues).toHaveProperty("days");
  });

  it("never leaks internal error details (SQL, hosts) to the model", async () => {
    const r = await executeTool(tools, "leaky", {}, ctx);
    expect(r).toMatchObject({ ok: false, errorKind: "internal" });
    const shown = JSON.stringify(r.result);
    expect(shown).not.toMatch(/postgres|FATAL|10\.0\.0\.12|6543/);
    expect(shown).toMatch(/don't guess/i);
  });

  it("times out slow tools instead of hanging the agent", async () => {
    const r = await executeTool(tools, "slow", {}, ctx, { timeoutMs: 20 });
    expect(r).toMatchObject({ ok: false, errorKind: "timeout" });
  });
});
