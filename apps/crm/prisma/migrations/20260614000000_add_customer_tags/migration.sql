-- Additive: Customer.tags (Postgres text[]), default empty array so existing rows are safe.
-- Owner applies this with the hotspot (see NEEDS-HARI-V2.md): `npm run db:migrate:prod`
-- (prisma migrate deploy), or run the equivalent ALTER directly in the Supabase SQL editor.
ALTER TABLE "Customer" ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
