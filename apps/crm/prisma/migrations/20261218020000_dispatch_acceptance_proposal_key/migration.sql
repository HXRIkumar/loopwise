-- Separate "claimed for dispatch" from "accepted by the channel service", and dedupe agent proposals.
-- Additive only: two new nullable columns, one unique index, one backfill.

-- Communication: set once the channel service 202-accepted the row (see lib/campaigns.ts fireCampaign)
ALTER TABLE "Communication" ADD COLUMN "acceptedAt" TIMESTAMP(3);

-- Backfill: rows that were already handed over must count as accepted, or the first fire after this
-- deploy would send them again. Anything with a receipt was sent, and before this column existed a
-- campaign only left APPROVED after the channel service accepted its rows. Rows of an APPROVED
-- campaign with no receipt stay un-accepted: an expired claim there is a fire that died mid-dispatch.
UPDATE "Communication" AS c
SET "acceptedAt" = COALESCE(c."dispatchedAt", c."createdAt")
FROM "Campaign" AS k
WHERE k."id" = c."campaignId"
  AND (k."status" <> 'APPROVED' OR c."status" <> 'QUEUED');

-- Campaign: idempotency key for propose_campaign retries inside one agent run
ALTER TABLE "Campaign" ADD COLUMN "proposalKey" TEXT;
CREATE UNIQUE INDEX "Campaign_proposalKey_key" ON "Campaign"("proposalKey");
