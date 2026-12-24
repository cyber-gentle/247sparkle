-- Identity photos are no longer kept: Dojah compares the live selfie and we
-- store only the result. Erase the links to photos saved before that.
--
-- Data only. The columns stay, because code is deployed separately from the
-- database here. The image files have to be deleted where they were stored.
UPDATE "riders" SET "facePhotoUrl" = NULL WHERE "facePhotoUrl" IS NOT NULL;
UPDATE "partners"
SET "ownerPhotoUrl" = NULL, "selfieUrl" = NULL, "ninPhotoUrl" = NULL
WHERE "ownerPhotoUrl" IS NOT NULL OR "selfieUrl" IS NOT NULL OR "ninPhotoUrl" IS NOT NULL;
