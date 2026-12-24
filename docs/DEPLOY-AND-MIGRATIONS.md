# Deploy & migration notes

Written after an 18-minute production outage on 2026-12-09. Read this before
merging anything that changes `prisma/schema.prisma`.

## What went wrong

`#40` added `pricing.isActive` and a migration for it. The code was deployed;
the migration was not. `/api/pricing` returned `500` because the query selected
a column the database did not have.

## The two facts that made it possible

1. **A merge can go live without any migration running.** The live build
   contained #40 (its `?all=true` branch was running, confirmed by observing a
   `500` on that path before the column existed) while the database did not
   contain #40's column. Whatever deploys this service, it deploys code and
   not schema. Treat "deployed" and "migrated" as two separate events with no
   ordering guarantee.
2. **Prisma migrations are not applied automatically.** The production
   database has no `_prisma_migrations` table at all, so no Prisma migration
   has ever been applied there. The `releaseCommand` in `render.yaml`
   (`scripts/migrate-release.mjs`) either is not configured on the live
   service or has never succeeded. Do not assume it runs.

## Rules that follow

- **Never ship code that selects a column a migration adds**, unless the code
  works when the column is absent. `src/lib/pricing-columns.ts` is the pattern:
  ask the database once per process, degrade to the old behaviour.
- **Verify against the live service, not against git.** `git log` tells you
  what merged. `curl` tells you what is running. Only trust the second.
- **Check for a marker, not a status code.** A `200` from the homepage proves
  nothing about a new route. Probe the new route itself.

## Migration history: what is actually in the production database

| Change                                                                                         | In DB?                                             |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `orders.partnerResponseDueAt`, `partnerAcceptedAt`, `partnerRejectReason`                      | yes                                                |
| `partner_payout_batches.amountKobo`, `failureReason`                                           | yes                                                |
| `pricing.isActive` + index                                                                     | yes — applied by hand 2026-12-09 to end the outage |
| `20261210_partner_verification` (partners + riders verification columns)                       | yes — applied by hand 2026-12-13                   |
| `20261211_rider_nin_liveness` (`faceMatchScore`, `verificationAttempts`, `lastVerificationAt`) | yes — applied by hand 2026-12-13                   |
| quotation status casing normalisation                                                          | unverifiable (table empty)                         |

So schema changes _do_ reach that database — just not via the release command.
How they reach it is still unknown and worth finding out.

## Why the verification columns became urgent

`#46` shipped rider NIN + selfie verification, and its routes _read and write_
those columns. But the damage was wider than the new routes: `prisma.user.findUnique`
with `include: { rider }` / `include: { partner }` selects **every** column on
the related model, so the moment the schema knew about `partners.cacNumber`,
**rider and partner login returned `500`** in production — before anyone
touched a verification screen. Customers were unaffected (`include` there
returned rows with only known columns).

Measured directly, not inferred: `POST /api/auth/partner/login` returned
`500` with `The column 'partners.cacNumber' does not exist in the current
database`, and both endpoints returned `200` minutes after the DDL was applied.

The lesson is broader than "gate the new query": **adding a column to the
Prisma schema ships a `SELECT` for it wherever an `include` touches that
model.** With `prisma db push`-style code deploys, a schema-only merge is
already a schema-dependent deploy.

## Turning on automatic migrations

`render.yaml` used `releaseCommand`, which Render does not support, so the
migration script never ran. It now uses `preDeployCommand`, which needs a paid
instance. The first time it runs, it stops the release and asks which migrations
the database already contains, because there is no history to read. To answer:

1. Take a database backup in Supabase.
2. Find the newest migration already in the database by checking for what each
   one adds, newest first. This lists the differences from the code:
   `npx prisma migrate diff --from-url "$DIRECT_URL" --to-schema-datamodel prisma/schema.prisma --script`
   An empty result means every schema change is in. Migrations that only change
   data do not show up there, so check those by hand:
   `20261209_quotation_status_uppercase`, `20261215_dropoff_inflight_rider_orders`,
   `20261216_clear_rider_locations` and `20261224_clear_identity_photo_links`. All
   four are safe to run again.
3. Set `MIGRATE_BASELINE_THROUGH` in Render to that migration's name and deploy.
   Every migration up to it is recorded as applied, and later ones are run.
4. Remove the variable once the release succeeds.

If one in the middle is missing, apply it by hand first. The variable can only
describe an unbroken run from the beginning.

## Open item

Confirm on the Render dashboard whether a **Pre-Deploy Command** exists on the
live service. If the service cannot be opened at all (suspended free instance),
that is a separate blocker: no deploys, no env changes, no release command.
