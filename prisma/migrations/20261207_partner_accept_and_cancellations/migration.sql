-- Partner acceptance of routed orders, and customer cancellation/refund requests.
ALTER TABLE "orders" ADD COLUMN "partnerAcceptedAt" TIMESTAMP(3);
ALTER TABLE "orders" ADD COLUMN "partnerRejectedAt" TIMESTAMP(3);
ALTER TABLE "orders" ADD COLUMN "partnerRejectReason" TEXT;
ALTER TABLE "orders" ADD COLUMN "partnerResponseDueAt" TIMESTAMP(3);

CREATE TABLE "cancellation_requests" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "adminNote" TEXT,
    "refundAmount" DOUBLE PRECISION,
    "refundReference" TEXT,
    "resolvedBy" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cancellation_requests_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cancellation_requests_orderId_key" ON "cancellation_requests"("orderId");
CREATE INDEX "cancellation_requests_status_createdAt_idx" ON "cancellation_requests"("status", "createdAt");

ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "cancellation_requests" ADD CONSTRAINT "cancellation_requests_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Prisma connects as the table owner, which bypasses RLS; enabling it keeps
-- Supabase's public anon/authenticated keys out of customer financial data.
ALTER TABLE "cancellation_requests" ENABLE ROW LEVEL SECURITY;
