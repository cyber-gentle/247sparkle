#!/usr/bin/env node
/**
 * Release-time migration step: runs before new code goes live, and stops the
 * release if the database cannot be brought up to date.
 *
 * The production database was built before Prisma migrations were in use, so it
 * has our tables but no record of which migrations it already contains. Prisma
 * refuses to touch a database like that. Someone has to say, once, which
 * migrations are already in it:
 *
 *   MIGRATE_BASELINE_THROUGH=<name of the newest migration already applied>
 *
 * Everything up to and including that one is recorded as applied, and the rest
 * are run normally. This script never guesses: recording a migration that was
 * not applied hides a missing column until a page that needs it breaks.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

const MIGRATIONS_DIR = path.join(process.cwd(), 'prisma', 'migrations');

const prismaCli = (...args) => execFileSync('npx', ['prisma', ...args], { stdio: 'inherit' });

async function databaseState() {
  const db = new PrismaClient();
  try {
    const [row] = await db.$queryRaw`
      SELECT to_regclass('_prisma_migrations') IS NOT NULL AS "hasHistory",
             to_regclass('users') IS NOT NULL AS "hasTables"`;
    const history = row.hasHistory
      ? await db.$queryRaw`SELECT migration_name AS name FROM "_prisma_migrations"`
      : [];
    return { recorded: new Set(history.map(({ name }) => name)), hasTables: row.hasTables };
  } finally {
    await db.$disconnect();
  }
}

async function main() {
  const names = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  const { recorded, hasTables } = await databaseState();
  const through = process.env.MIGRATE_BASELINE_THROUGH?.trim();
  // With the variable still set, a run that was interrupted part way carries on.
  if (hasTables && (recorded.size === 0 || through)) {
    if (!through || !names.includes(through)) {
      throw new Error(
        `${through ? `"${through}" is not a migration.` : 'This database has no migration history.'} ` +
          'Set MIGRATE_BASELINE_THROUGH to the newest migration it already contains. ' +
          'See docs/DEPLOY-AND-MIGRATIONS.md.'
      );
    }
    for (const name of names.slice(0, names.indexOf(through) + 1)) {
      if (recorded.has(name)) continue;
      console.log(`[migrate] recording ${name} as already applied`);
      prismaCli('migrate', 'resolve', '--applied', name);
    }
  }

  console.log('[migrate] applying pending migrations');
  prismaCli('migrate', 'deploy');
  console.log('[migrate] done');
}

main().catch((error) => {
  console.error(`[migrate] release stopped: ${error.message}`);
  process.exit(1);
});
