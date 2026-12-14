-- Partner liveness captured during signup, before the partner row exists.
--
-- Additive only. Existing partners keep NULL for every column, which is
-- accurate: nobody was checked at signup before this existed, and their
-- verdict comes from the admin-run verifyPartner step instead.
ALTER TABLE "partners"
  ADD COLUMN IF NOT EXISTS "selfieUrl" TEXT,
  ADD COLUMN IF NOT EXISTS "faceMatchScore" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "livenessStatus" TEXT,
  ADD COLUMN IF NOT EXISTS "livenessReason" TEXT;
