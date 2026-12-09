import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  pricing: { findMany: vi.fn(), update: vi.fn(), findFirst: vi.fn() },
  order: { create: vi.fn() },
  auditLog: { create: vi.fn() },
  $queryRaw: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/api-auth', () => ({
  requireRole: vi
    .fn()
    .mockResolvedValue({ ok: true, session: { userId: 'admin-1', role: 'ADMIN' } }),
}));

import { resetPricingColumnCache } from '@/lib/pricing-columns';
import { GET, PUT } from '@/app/api/pricing/route';

function putRequest(body: unknown) {
  return new NextRequest('http://localhost/api/pricing', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('retired prices', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPricingColumnCache();
    // These tests are about behaviour once the column exists.
    db.$queryRaw.mockResolvedValue([{ present: true }]);
    db.pricing.findMany.mockResolvedValue([]);
    db.pricing.update.mockImplementation(async ({ where, data }) => ({ id: where.id, ...data }));
  });

  it('hides retired items from the public price list', async () => {
    await GET(new NextRequest('http://localhost/api/pricing'));

    expect(db.pricing.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isActive: true } })
    );
  });

  it('shows retired items to the admin so they can be revived', async () => {
    await GET(new NextRequest('http://localhost/api/pricing?all=true'));

    expect(db.pricing.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: undefined }));
  });

  it('retires an item without touching its price', async () => {
    const response = await PUT(
      putRequest({ updates: [{ id: 'p1', unitPrice: 2500, isActive: false }] })
    );

    expect(response.status).toBe(200);
    expect(db.pricing.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { unitPrice: 2500, unitPriceKobo: 250_000, isActive: false },
    });
  });

  it('leaves isActive alone when the update does not mention it', async () => {
    await PUT(putRequest({ updates: [{ id: 'p1', unitPrice: 3000 }] }));

    const data = db.pricing.update.mock.calls[0][0].data;
    expect('isActive' in data).toBe(false);
  });

  it('rejects a non-boolean isActive instead of guessing', async () => {
    const response = await PUT(
      putRequest({ updates: [{ id: 'p1', unitPrice: 3000, isActive: 'yes' }] })
    );

    expect(response.status).toBe(400);
    expect(db.pricing.update).not.toHaveBeenCalled();
  });
});

describe('before the isActive migration has run', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPricingColumnCache();
    db.$queryRaw.mockResolvedValue([{ present: false }]);
    db.pricing.findMany.mockResolvedValue([]);
    db.pricing.update.mockImplementation(async ({ where, data }) => ({ id: where.id, ...data }));
  });

  it('still serves the price list instead of failing with a 500', async () => {
    const response = await GET(new NextRequest('http://localhost/api/pricing'));

    expect(response.status).toBe(200);
    // No isActive filter, because the column it would filter on is absent.
    expect(db.pricing.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: undefined }));
  });

  it('refuses to retire a price, and says why, rather than erroring obscurely', async () => {
    const response = await PUT(
      putRequest({ updates: [{ id: 'p1', unitPrice: 2500, isActive: false }] })
    );

    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/migration/i);
    expect(db.pricing.update).not.toHaveBeenCalled();
  });

  it('still allows a plain price change', async () => {
    const response = await PUT(putRequest({ updates: [{ id: 'p1', unitPrice: 2500 }] }));

    expect(response.status).toBe(200);
    expect(db.pricing.update).toHaveBeenCalled();
  });
});
