import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PARTNER_REVENUE_SHARE } from '@/lib/commission-rates';

const db = vi.hoisted(() => ({
  partner: { findUnique: vi.fn() },
  order: { findFirst: vi.fn() },
}));
const authLib = vi.hoisted(() => ({ requireRole: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/api-auth', () => ({ requireRole: authLib.requireRole }));

import { GET } from '@/app/api/partner/orders/[id]/route';

function params(id: string) {
  return { params: Promise.resolve({ id }) };
}

function detailOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    status: 'IN_CLEANING',
    serviceType: 'LAUNDRY',
    totalAmount: 4000,
    createdAt: new Date('2026-12-05T09:00:00Z'),
    updatedAt: new Date('2026-12-06T09:00:00Z'),
    scheduledDate: new Date('2026-12-05T00:00:00Z'),
    scheduledTime: '09:00',
    pickupOption: 'HOME_PICKUP',
    pickupAddress: '12 Market Road, Lagos',
    deliveryAddress: '12 Market Road, Lagos',
    customer: { user: { fullName: 'Ada Obi', phone: '08000000001' } },
    rider: { user: { fullName: 'Tunde Adeyemi', phone: '08000000002' } },
    items: [
      { id: 'item-1', itemName: 'Shirts', quantity: 4, isWhiteGroup: false },
      { id: 'item-2', itemName: 'Singlets', quantity: 2, isWhiteGroup: true },
    ],
    ...overrides,
  };
}

describe('GET /api/partner/orders/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authLib.requireRole.mockResolvedValue({
      ok: true,
      session: { userId: 'partner-user', email: 'partner@test', role: 'PARTNER' },
    });
    db.partner.findUnique.mockResolvedValue({ id: 'partner-1' });
  });

  it('rejects unauthenticated callers', async () => {
    authLib.requireRole.mockResolvedValue({
      ok: false,
      response: Response.json({ error: 'Unauthorized' }, { status: 401 }),
    });
    const response = await GET(
      new NextRequest('http://localhost/api/partner/orders/order-1'),
      params('order-1')
    );
    expect(response.status).toBe(401);
    expect(db.order.findFirst).not.toHaveBeenCalled();
  });

  it("scopes the lookup to the signed-in partner's orders", async () => {
    db.order.findFirst.mockResolvedValue(detailOrder());

    const response = await GET(
      new NextRequest('http://localhost/api/partner/orders/order-1'),
      params('order-1')
    );
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(db.order.findFirst.mock.calls[0][0].where).toEqual({
      id: 'order-1',
      partnerId: 'partner-1',
    });
    expect(data.order.partnerPayout).toBe(4000 * PARTNER_REVENUE_SHARE);
    expect(data.order.canMarkReady).toBe(true);
    expect(data.order.customer.name).toBe('Ada Obi');
    expect(data.order.rider).toEqual({ name: 'Tunde Adeyemi', phone: '08000000002' });
    expect(data.order.items).toHaveLength(2);
    expect(data.order.items[1].isWhiteGroup).toBe(true);
    // Completed timestamp only exists for completed orders.
    expect(data.order.completedAt).toBeNull();
  });

  it("returns 404 for another partner's order without leaking it exists", async () => {
    db.order.findFirst.mockResolvedValue(null);

    const response = await GET(
      new NextRequest('http://localhost/api/partner/orders/someone-else'),
      params('someone-else')
    );

    expect(response.status).toBe(404);
  });

  it('returns 404 when the signed-in user has no partner record', async () => {
    db.partner.findUnique.mockResolvedValue(null);

    const response = await GET(
      new NextRequest('http://localhost/api/partner/orders/order-1'),
      params('order-1')
    );

    expect(response.status).toBe(404);
    expect(db.order.findFirst).not.toHaveBeenCalled();
  });
});
