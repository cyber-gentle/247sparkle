-- Drop-off orders now go customer -> shop -> customer with no rider. Before this
-- change a drop-off order had no route of its own, so every one that got past
-- payment was collected from the customer by a rider and then taken to a shop.
-- Those orders are still in flight and a rider still has to bring them back.
--
-- Left as PARTNER_DROPOFF they would now be treated as "customer collects at the
-- shop", which is wrong for items a rider physically took from the customer's
-- door. A rider commission row exists for exactly the orders a rider handled (it
-- is created when the rider takes the job), and never exists for an order that
-- follows the new route, so it is the test used here.
--
-- Data only; no schema change. Orders already COMPLETED or CANCELLED are history
-- and are left exactly as the customer booked them.
UPDATE "orders" o
SET "pickupOption" = 'HOME_PICKUP'
WHERE o."pickupOption" = 'PARTNER_DROPOFF'
  AND o."status" NOT IN ('COMPLETED', 'CANCELLED')
  AND EXISTS (
    SELECT 1 FROM "commissions" c
    WHERE c."orderId" = o."id" AND c."riderId" IS NOT NULL
  );
