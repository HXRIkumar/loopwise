/**
 * Next.js calls register() once per server instance, before any request. Tracing is Node-only
 * (the Edge middleware never calls a model or a tool).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { registerTelemetry } = await import("./lib/telemetry/register");
  registerTelemetry();
}
