-- Run telemetry on AgentRun: latency, tokens, cost and the OpenTelemetry trace id.
-- Purely additive (nullable columns + an index), safe to apply on a live table.
ALTER TABLE "AgentRun" ADD COLUMN "userId" TEXT;
ALTER TABLE "AgentRun" ADD COLUMN "status" TEXT;
ALTER TABLE "AgentRun" ADD COLUMN "model" TEXT;
ALTER TABLE "AgentRun" ADD COLUMN "latencyMs" INTEGER;
ALTER TABLE "AgentRun" ADD COLUMN "llmLatencyMs" INTEGER;
ALTER TABLE "AgentRun" ADD COLUMN "toolCalls" INTEGER;
ALTER TABLE "AgentRun" ADD COLUMN "toolErrors" INTEGER;
ALTER TABLE "AgentRun" ADD COLUMN "inputTokens" INTEGER;
ALTER TABLE "AgentRun" ADD COLUMN "outputTokens" INTEGER;
ALTER TABLE "AgentRun" ADD COLUMN "costUsd" DOUBLE PRECISION;
ALTER TABLE "AgentRun" ADD COLUMN "traceId" TEXT;

CREATE INDEX "AgentRun_createdAt_idx" ON "AgentRun"("createdAt");
