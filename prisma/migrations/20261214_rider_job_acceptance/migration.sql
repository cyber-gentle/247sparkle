-- Rider job acceptance, and paying each rider for the leg they ran.
--
-- Additive: three nullable/defaulted order columns and one nullable commission
-- column. Two backfills keep today's in-flight work moving:
--
--  1. Orders that already have a rider were being worked under the old rules,
--     where assignment was the commitment. Mark them accepted so none is
--     stranded waiting for a tap nobody knew was needed.
--  2. A completed order's final rider was already credited to their wallet.
--     Mark those commissions credited so the new "credit once" rule cannot pay
--     them a second time.
--
-- Pickup riders on orders completed before this change were never credited
-- (their commission row exists but the wallet was not touched). That is left
-- as is; it is a separate, owner-approved decision.
ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "riderAcceptedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "riderResponseDueAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "declinedRiderIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "commissions"
  ADD COLUMN IF NOT EXISTS "walletCreditedAt" TIMESTAMP(3);

UPDATE "orders" SET "riderAcceptedAt" = "updatedAt"
WHERE "riderId" IS NOT NULL AND "riderAcceptedAt" IS NULL;

UPDATE "commissions" c SET "walletCreditedAt" = o."updatedAt"
FROM "orders" o
WHERE c."orderId" = o."id"
  AND o."status" = 'COMPLETED'
  AND c."riderId" IS NOT NULL
  AND c."riderId" = o."riderId"
  AND c."walletCreditedAt" IS NULL;
