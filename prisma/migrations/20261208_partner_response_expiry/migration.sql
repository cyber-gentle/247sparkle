-- Track which shops an order has already passed through, so re-routing never
-- offers it back to a partner that declined it or let its window lapse.
ALTER TABLE "orders" ADD COLUMN "declinedPartnerIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
