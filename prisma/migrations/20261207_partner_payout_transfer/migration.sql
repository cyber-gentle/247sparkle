-- Record partner payouts made by Paystack transfer.
ALTER TABLE "commissions" ADD COLUMN "payoutReference" TEXT;
ALTER TABLE "commissions" ADD COLUMN "payoutTransferCode" TEXT;
ALTER TABLE "commissions" ADD COLUMN "payoutRecipientCode" TEXT;
ALTER TABLE "commissions" ADD COLUMN "payoutFailureReason" TEXT;
ALTER TABLE "commissions" ADD COLUMN "paidAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "commissions_payoutReference_key" ON "commissions"("payoutReference");
CREATE UNIQUE INDEX "commissions_orderId_partnerId_key" ON "commissions"("orderId", "partnerId");
