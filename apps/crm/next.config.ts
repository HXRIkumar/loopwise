import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Node-only libraries that must not be bundled (pino spawns worker threads; OTel patches globals).
  serverExternalPackages: ["pino", "@opentelemetry/sdk-trace-node", "@langfuse/otel"],
};

export default nextConfig;
