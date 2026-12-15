import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  join(process.cwd(), 'prisma/migrations/20261215_dropoff_inflight_rider_orders/migration.sql'),
  'utf8'
);
const statements = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');

describe('migration 20261215_dropoff_inflight_rider_orders', () => {
  it('changes data only: one UPDATE on orders and no schema change', () => {
    expect(statements.match(/\bUPDATE\b/gi)).toHaveLength(1);
    expect(statements).toMatch(/UPDATE "orders"/);
    expect(statements).not.toMatch(/\b(ALTER|DROP|CREATE|DELETE|TRUNCATE)\b/i);
  });

  it('touches only drop-off orders that are still in flight', () => {
    expect(statements).toMatch(/"pickupOption" = 'PARTNER_DROPOFF'/);
    expect(statements).toMatch(/"status" NOT IN \('COMPLETED', 'CANCELLED'\)/);
  });

  it('only reclassifies orders a rider already handled', () => {
    expect(statements).toMatch(/EXISTS \(\s*SELECT 1 FROM "commissions"/);
    expect(statements).toMatch(/c\."riderId" IS NOT NULL/);
  });
});
