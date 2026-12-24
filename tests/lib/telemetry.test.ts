import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ auditLog: { create: vi.fn() } }));
vi.mock('@/lib/db', () => ({ default: db }));

import { pathPattern, recordError } from '@/lib/telemetry';

describe('error counts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.auditLog.create.mockResolvedValue({});
  });

  it('writes a repeating error once a minute', async () => {
    await recordError('SERVER_ERROR', 'Same thing', 1_000);
    await recordError('SERVER_ERROR', 'Same thing', 2_000);
    await recordError('SERVER_ERROR', 'Other thing', 2_000);
    await recordError('SERVER_ERROR', 'Same thing', 62_000);
    expect(db.auditLog.create).toHaveBeenCalledTimes(3);
  });

  it('never throws when the database is what is broken', async () => {
    db.auditLog.create.mockRejectedValue(new Error('down'));
    await expect(recordError('SERVER_ERROR', 'While down', 1_000)).resolves.toBeUndefined();
  });

  it('leaves ids and query strings out of paths', () => {
    expect(pathPattern('/customer/orders/cmy0vzghp000hkqcleb472iom?email=a@b.c')).toBe(
      '/customer/orders/:id'
    );
  });
});
