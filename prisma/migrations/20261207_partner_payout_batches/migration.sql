-- End-of-day partner payout batches: one Paystack transfer per partner per day.
CREATE TABLE "partner_payout_batches" (
    "id" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "batchDate" DATE NOT NULL,
    "amountKobo" INTEGER NOT NULL,
    "orderCount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reference" TEXT,
    "transferCode" TEXT,
    "recipientCode" TEXT,
    "failureReason" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partner_payout_batches_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "commissions" ADD COLUMN "batchId" TEXT;

CREATE UNIQUE INDEX "partner_payout_batches_reference_key" ON "partner_payout_batches"("reference");
CREATE UNIQUE INDEX "partner_payout_batches_partnerId_batchDate_key" ON "partner_payout_batches"("partnerId", "batchDate");
CREATE INDEX "partner_payout_batches_status_batchDate_idx" ON "partner_payout_batches"("status", "batchDate");

ALTER TABLE "partner_payout_batches" ADD CONSTRAINT "partner_payout_batches_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "partner_payout_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Prisma connects as the table owner, which bypasses RLS; enabling it keeps
-- Supabase's public anon/authenticated keys out of partner payout records.
ALTER TABLE "partner_payout_batches" ENABLE ROW LEVEL SECURITY;
