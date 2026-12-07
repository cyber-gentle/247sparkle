import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { partnerPayoutFromOrder } from '@/lib/commission-rates';

const db = vi.hoisted(() => ({
  partner: { findUnique: vi.fn() },
  order: { findMany: vi.fn() },
  commission: { findMany: vi.fn() },
}));
const auth = vi.hoisted(() => ({ requireRole: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/api-auth', () => auth);

import { GET } from '@/app/api/partner/earnings/route';

function req() {
  return new NextRequest('http://localhost/api/partner/earnings');
}

function completedOrder(id: string, totalKobo: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    serviceType: 'LAUNDRY',
    totalAmount: totalKobo / 100,
    totalKobo,
    createdAt: new Date('2026-12-01T10:00:00Z'),
    updatedAt: new Date('2026-12-05T10:00:00Z'),
    customer: { user: { fullName: 'Ada Obi' } },
    ...overrides,
  };
}

describe('GET /api/partner/earnings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.requireRole.mockResolvedValue({
      ok: true,
      session: { userId: 'partner-user', role: 'PARTNER' },
    });
    db.partner.findUnique.mockResolvedValue({ id: 'partner-1' });
  });

  it('rejects unauthenticated requests', async () => {
    auth.requireRole.mockResolvedValue({
      ok: false,
      response: Response.json({ error: 'Unauthorized' }, { status: 401 }),
    });
    expect((await GET(req())).status).toBe(401);
    expect(db.order.findMany).not.toHaveBeenCalled();
  });

  it('counts only completed orders and splits paid from awaiting payment', async () => {
    // ₦5,000 delivered + ₦2,000 delivered, one with a successful transfer.
    db.order.findMany.mockResolvedValue([
      completedOrder('order-1', 500_000),
      completedOrder('order-2', 200_000),
    ]);
    const paidAmountKobo = partnerPayoutFromOrder(500_000, 5000);
    db.commission.findMany.mockResolvedValue([
      {
        id: 'payout-1',
        orderId: 'order-1',
        amountKobo: paidAmountKobo,
        amount: paidAmountKobo / 100,
        status: 'PAID',
        paidAt: new Date('2026-12-06T09:00:00Z'),
        payoutReference: 'partner-payout-order-1',
        payoutFailureReason: null,
      },
    ]);

    const response = await GET(req());
    const data = await response.json();

    expect(response.status).toBe(200);
    // The lookup must scope to this partner and completed orders only.
    expect(db.order.findMany.mock.calls[0][0].where).toEqual({
      partnerId: 'partner-1',
      status: 'COMPLETED',
    });

    const order2Kobo = partnerPayoutFromOrder(200_000, 2000);
    expect(data.totalEarnedKobo).toBe(paidAmountKobo + order2Kobo);
    expect(data.paidKobo).toBe(paidAmountKobo);
    expect(data.awaitingPaymentKobo).toBe(order2Kobo);

    const byId = Object.fromEntries(data.completedOrders.map((o: any) => [o.id, o]));
    expect(byId['order-1'].paymentStatus).toBe('PAID');
    // A pending transfer is not paid — it stays awaiting payment.
    expect(byId['order-2'].paymentStatus).toBe('AWAITING');
  });

  it('treats an order with no payout record as awaiting payment, never paid', async () => {
    db.order.findMany.mockResolvedValue([completedOrder('order-3', 300_000)]);
    db.commission.findMany.mockResolvedValue([]);

    const data = await (await GET(req())).json();

    expect(data.paidKobo).toBe(0);
    expect(data.awaitingPaymentKobo).toBe(data.totalEarnedKobo);
    expect(data.completedOrders[0].paymentStatus).toBe('AWAITING');
  });

  it('does not count a PENDING payout row as paid', async () => {
    db.order.findMany.mockResolvedValue([completedOrder('order-4', 400_000)]);
    db.commission.findMany.mockResolvedValue([
      {
        id: 'payout-4',
        orderId: 'order-4',
        amountKobo: partnerPayoutFromOrder(400_000, 4000),
        amount: 3400,
        status: 'PENDING',
        paidAt: null,
        payoutReference: 'partner-payout-order-4',
        payoutFailureReason: null,
      },
    ]);

    const data = await (await GET(req())).json();

    expect(data.paidKobo).toBe(0);
    expect(data.awaitingPaymentKobo).toBe(partnerPayoutFromOrder(400_000, 4000));
  });

  it('returns 404 when the signed-in user has no partner record', async () => {
    db.partner.findUnique.mockResolvedValue(null);
    expect((await GET(req())).status).toBe(404);
  });
});
