-- Partner acceptance of routed orders, and customer cancellation/refund requests.
ALTER TABLE "orders" ADD COLUMN "partnerAcceptedAt" TIMESTAMP(3);
ALTER TABLE "orders" ADD COLUMN "partnerRejectedAt" TIMESTAMP(3);
ALTER TABLE "orders" ADD COLUMN "partnerRejectReason" TEXT;
ALTER TABLE "orders" ADD COLUMN "partnerResponseDueAt" TIMESTAMP(3);
