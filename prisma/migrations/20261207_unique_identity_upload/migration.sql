-- A private upload receipt may be consumed by at most one partner.
-- Legacy public URL records are not affected by this partial index.
CREATE UNIQUE INDEX "partners_private_identity_unique"
ON "partners" ("ninPhotoUrl")
WHERE "ninPhotoUrl" LIKE 'private-identity:%';
