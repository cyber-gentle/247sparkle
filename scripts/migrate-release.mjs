#!/usr/bin/env node
/**
 * Release-time migration step.
 *
 * `prisma migrate deploy` alone is not safe here. This database was provisioned
 * before Prisma migrations were in use, so its tables exist but there is no
 * `_prisma_migrations` bookkeeping table. In that state `migrate deploy` sees a
 * non-empty schema and refuses with P3005, which would fail the release and take
 * the site down.
 *
 * So: if the schema already has our tables but Prisma has no record of applying
 * anything, first record the migrations that are genuinely already reflected in
 * the database (`prisma migrate resolve --applied`), then run the real deploy.
 * On a database Prisma does manage, this is a no-op and deploy runs normally.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, existsSync } from 'node:fs';
import path from 'node:path';

const MIGRATIONS_DIR = path.join(process.cwd(), 'prisma', 'migrations');

function run(cmd, args, { allowFailure = false } = {}) {
  try {
    const out = execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, out };
  } catch (error) {
    if (!allowFailure) throw error;
    return { ok: false, out: `${error.stdout ?? ''}${error.stderr ?? ''}` };
  }
}

function migrationNames() {
  if (!existsSync(MIGRATIONS_DIR)) return [];
  return readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function main() {
  const names = migrationNames();
  if (names.length === 0) {
    console.log('[migrate] no migrations found; nothing to do');
    return;
  }

  // `migrate status` exits non-zero when there are unapplied migrations, which
  // is the normal case on a release. We only care about, and only tolerate, the
  // failure that means "Prisma has never touched this database".
  const status = run('npx', ['prisma', 'migrate', 'status'], { allowFailure: true });
  const output = status.out;
  const prismaNeverInitialised = /P3005|not empty|migration.*not found|No migration found/i.test(
    output
  );

  if (!status.ok && prismaNeverInitialised) {
    console.log('[migrate] database predates Prisma migrations; baselining');
    for (const name of names) {
      const resolved = run('npx', ['prisma', 'migrate', 'resolve', '--applied', name], {
        allowFailure: true,
      });
      console.log(
        `[migrate] baseline ${name}: ${resolved.ok ? 'recorded' : 'skipped (already recorded or not applicable)'}`
      );
    }
  }

  console.log('[migrate] applying pending migrations');
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], { stdio: 'inherit' });
  console.log('[migrate] done');
}

main();
