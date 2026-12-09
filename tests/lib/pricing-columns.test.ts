import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ $queryRaw: vi.fn() }));
const logger = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/logger', () => ({ logger }));

import { hasPricingActiveColumn, resetPricingColumnCache } from '@/lib/pricing-columns';

describe('pricing.isActive availability', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPricingColumnCache();
  });

  it('reports false when the migration has not run', async () => {
    db.$queryRaw.mockResolvedValue([{ present: false }]);

    expect(await hasPricingActiveColumn()).toBe(false);
    expect(logger.warn).toHaveBeenCalledWith(
      'pricing_isActive_missing',
      expect.objectContaining({ note: expect.any(String) })
    );
  });

  it('reports true once the column exists', async () => {
    db.$queryRaw.mockResolvedValue([{ present: true }]);

    expect(await hasPricingActiveColumn()).toBe(true);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('asks the database only once per process', async () => {
    db.$queryRaw.mockResolvedValue([{ present: true }]);

    await hasPricingActiveColumn();
    await hasPricingActiveColumn();
    await hasPricingActiveColumn();

    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('assumes the column exists if the check itself fails, rather than hiding prices', async () => {
    db.$queryRaw.mockRejectedValue(new Error('connection reset'));

    expect(await hasPricingActiveColumn()).toBe(true);
    expect(logger.warn).toHaveBeenCalledWith('pricing_column_check_failed', expect.anything());
  });
});
