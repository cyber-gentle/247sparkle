-- Retire a price without deleting it.
--
-- Deleting a pricing row would orphan the price that past orders were charged:
-- order items store a copy, but admins still expect to look up "what did we
-- charge for this, and what is it now". A discontinued item is deactivated
-- instead — it leaves the public list and stops accepting new orders, while
-- every historical order keeps the row it was priced with.
ALTER TABLE "pricing" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;

-- The public list and the order-pricing lookup both filter by
-- serviceType + isActive, so index that pair.
CREATE INDEX "pricing_serviceType_isActive_idx" ON "pricing"("serviceType", "isActive");
