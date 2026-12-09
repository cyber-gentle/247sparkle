-- Quotation statuses are stored upper case everywhere: creation writes 'NEW',
-- the admin dashboard counts 'NEW', and the update endpoint now accepts and
-- stores 'NEW' | 'RESPONDED' | 'CONVERTED'.
--
-- Earlier builds of the update endpoint accepted lower case only, so a row
-- could in principle hold a lower-case value. Normalise any that exist.
UPDATE "quotations" SET "status" = upper("status") WHERE "status" <> upper("status");
