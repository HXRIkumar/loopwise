-- Long-term agent memory. Additive: one new table + indexes.
CREATE TABLE "AgentMemory" (
    "id" TEXT NOT NULL,
    "ownerUserId" TEXT,
    "kind" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "campaignId" TEXT,
    "importance" INTEGER NOT NULL DEFAULT 2,
    "useCount" INTEGER NOT NULL DEFAULT 0,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentMemory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AgentMemory_ownerUserId_createdAt_idx" ON "AgentMemory"("ownerUserId", "createdAt");
CREATE INDEX "AgentMemory_kind_idx" ON "AgentMemory"("kind");
