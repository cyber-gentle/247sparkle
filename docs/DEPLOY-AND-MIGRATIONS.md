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

| Change | In DB? |
|---|---|
| `orders.partnerResponseDueAt`, `partnerAcceptedAt`, `partnerRejectReason` | yes |
| `partner_payout_batches.amountKobo`, `failureReason` | yes |
| `pricing.isActive` + index | yes — applied by hand 2026-12-09 to end the outage |
| quotation status casing normalisation | unverifiable (table empty) |

So schema changes *do* reach that database — just not via the release command.
How they reach it is still unknown and worth finding out.

## Open item

Confirm on the Render dashboard whether a **Release Command** exists on the
live service. If the service cannot be opened at all (suspended free instance),
that is a separate blocker: no deploys, no env changes, no release command.
