-- Rider NIN + selfie verification (Dojah), with a review band.
--
-- Additive only. Existing riders become UNVERIFIED, which is accurate: none
-- of them has been checked against NIMC.
ALTER TABLE "riders"
  ADD COLUMN IF NOT EXISTS "faceMatchScore" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "verificationAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "lastVerificationAt" TIMESTAMP(3);
