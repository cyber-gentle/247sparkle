-- Preserve the checkout URL so retries can resume the same provider transaction.
ALTER TABLE "orders" ADD COLUMN "paystackCheckoutUrl" TEXT;
