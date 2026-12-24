-- Rider GPS is no longer collected: no screen ever used it, and riders were not
-- told about it. Erase what was stored.
--
-- Data only. The columns stay, because code is deployed separately from the
-- database here and removing a column the running code still selects would break
-- rider sign-in.
UPDATE "riders"
SET "currentLatitude" = NULL, "currentLongitude" = NULL, "lastLocationUpdate" = NULL
WHERE "currentLatitude" IS NOT NULL
   OR "currentLongitude" IS NOT NULL
   OR "lastLocationUpdate" IS NOT NULL;
