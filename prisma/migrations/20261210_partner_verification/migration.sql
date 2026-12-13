-- Identity verification state for partners and riders (Dojah: CAC + NIMC).
--
-- Additive only: every column is nullable or has a default, so existing rows
-- stay valid and become UNVERIFIED. No NIN is stored — only the outcome, the
-- official name from the registry, and the reason a check failed.
ALTER TABLE "partners"
  ADD COLUMN IF NOT EXISTS "cacNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "cacCompanyName" TEXT,
  ADD COLUMN IF NOT EXISTS "ninVerifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cacVerifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "verifiedName" TEXT,
  ADD COLUMN IF NOT EXISTS "verificationStatus" TEXT NOT NULL DEFAULT 'UNVERIFIED',
  ADD COLUMN IF NOT EXISTS "verificationReason" TEXT;

ALTER TABLE "riders"
  ADD COLUMN IF NOT EXISTS "ninVerifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "verifiedName" TEXT,
  ADD COLUMN IF NOT EXISTS "verificationStatus" TEXT NOT NULL DEFAULT 'UNVERIFIED',
  ADD COLUMN IF NOT EXISTS "verificationReason" TEXT;
