-- Idempotency keys, an atomic dispatch claim on Communication, and indexes for the hot queries.
-- Additive only: new nullable column, new table, new indexes.

-- Communication: claim-for-dispatch marker (see lib/campaigns.ts fireCampaign)
ALTER TABLE "Communication" ADD COLUMN "dispatchedAt" TIMESTAMP(3);

-- Stored responses for Idempotency-Key requests
CREATE TABLE "IdempotencyKey" (
    "scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "status" INTEGER,
    "responseBody" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "IdempotencyKey_pkey" PRIMARY KEY ("scope","key")
);
CREATE INDEX "IdempotencyKey_createdAt_idx" ON "IdempotencyKey"("createdAt");

-- Hot-path indexes
CREATE INDEX "Customer_lastOrderDate_idx" ON "Customer"("lastOrderDate");
CREATE INDEX "Customer_ltv_idx" ON "Customer"("ltv");
CREATE INDEX "Order_customerId_createdAt_idx" ON "Order"("customerId", "createdAt");
CREATE INDEX "Campaign_createdAt_idx" ON "Campaign"("createdAt");
CREATE INDEX "Communication_campaignId_status_idx" ON "Communication"("campaignId", "status");
