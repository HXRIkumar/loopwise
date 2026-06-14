-- Per-employee ownership (Part C): additive nullable owner refs (scalar to User.id) + indexes.
-- Existing rows are NULL until the backfill (scripts/backfill-owners.ts) assigns them.
ALTER TABLE "Customer" ADD COLUMN "ownerId" TEXT;
ALTER TABLE "Campaign" ADD COLUMN "ownerId" TEXT;
CREATE INDEX "Customer_ownerId_idx" ON "Customer"("ownerId");
CREATE INDEX "Campaign_ownerId_idx" ON "Campaign"("ownerId");
