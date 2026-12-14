-- One account per person: lower-case emails, canonical phone keys, NIN
-- fingerprints that are unique across every role.
--
-- Additive apart from the email lower-casing, which only touches rows whose
-- email has an uppercase character. Checked against the live database before
-- writing: no two rows differ only by case, no two phones are the same number,
-- so neither unique index below can collide on existing data.
UPDATE "users" SET "email" = lower("email") WHERE "email" <> lower("email");

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "phoneKey" TEXT,
  ADD COLUMN IF NOT EXISTS "ninFingerprint" TEXT;

-- Backfill phoneKey in the same canonical form the app writes: digits only,
-- 234 country code, no leading zero. A row whose phone cannot be parsed as a
-- Nigerian mobile is left null rather than guessed at.
UPDATE "users" u
SET "phoneKey" = v."key"
FROM (
  SELECT id,
    CASE
      WHEN digits ~ '^0[789][0-9]{9}$' THEN '234' || substr(digits, 2)
      WHEN digits ~ '^234[789][0-9]{9}$' THEN digits
      WHEN digits ~ '^[789][0-9]{9}$' THEN '234' || digits
    END AS "key"
  FROM (
    SELECT id, regexp_replace(coalesce("phone", ''), '[^0-9]', '', 'g') AS digits
    FROM "users"
  ) d
) v
WHERE u.id = v.id AND v."key" IS NOT NULL;

CREATE UNIQUE INDEX "users_phoneKey_key" ON "users"("phoneKey");
CREATE UNIQUE INDEX "users_ninFingerprint_key" ON "users"("ninFingerprint");
