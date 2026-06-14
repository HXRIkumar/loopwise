-- Additive, nullable branch/region label for role-based scoping (Part 3). Existing rows are safe
-- (NULL → effective branch derives in-memory until backfilled). Indexed for marketer-scoped queries.
ALTER TABLE "Customer" ADD COLUMN "branch" TEXT;
CREATE INDEX "Customer_branch_idx" ON "Customer"("branch");
