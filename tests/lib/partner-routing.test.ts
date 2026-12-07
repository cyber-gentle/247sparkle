import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  partner: { findMany: vi.fn() },
  order: { findUnique: vi.fn(), updateMany: vi.fn() },
}));

vi.mock('@/lib/db', () => ({ default: db }));

import { findNextPartner, offerOrderToPartner } from '@/lib/partner-routing';
import { PARTNER_RESPONSE_WINDOW_MS } from '@/lib/order-state';

describe('findNextPartner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.partner.findMany.mockResolvedValue([]);
  });

  it('picks the approved, available shop with the fewest open orders', async () => {
    db.partner.findMany.mockResolvedValue([
      { id: 'a', businessName: 'A', _count: { assignedOrders: 4 } },
      { id: 'b', businessName: 'B', _count: { assignedOrders: 1 } },
      { id: 'c', businessName: 'C', _count: { assignedOrders: 2 } },
    ]);

    const chosen = await findNextPartner();

    expect(chosen).toEqual({ id: 'b', businessName: 'B' });
    // only shops that are approved and open for work are considered
    const where = db.partner.findMany.mock.calls[0][0].where;
    expect(where.approvalStatus).toBe('APPROVED');
    expect(where.workloadStatus).toBe('AVAILABLE');
  });

  it('counts an unanswered routed order as open work', async () => {
    db.partner.findMany.mockResolvedValue([
      { id: 'a', businessName: 'A', _count: { assignedOrders: 0 } },
    ]);

    await findNextPartner();

    const count = db.partner.findMany.mock.calls[0][0].select._count.select.assignedOrders;
    // PICKED_UP is exactly the state where a shop is still deciding
    expect(count.where.status.in).toContain('PICKED_UP');
    expect(count.where.status.in).toContain('IN_CLEANING');
  });

  it('excludes every shop the order has already been through', async () => {
    await findNextPartner({ excludeIds: ['x', 'y'] });

    expect(db.partner.findMany.mock.calls[0][0].where.id).toEqual({ notIn: ['x', 'y'] });
  });

  it('omits the exclusion clause entirely when the list is empty', async () => {
    await findNextPartner({ excludeIds: [] });

    expect(db.partner.findMany.mock.calls[0][0].where.id).toBeUndefined();
  });

  it('returns null rather than guessing when nobody is available', async () => {
    const chosen = await findNextPartner();
    expect(chosen).toBeNull();
  });
});

describe('offerOrderToPartner', () => {
  const NOW = new Date('2026-12-06T12:00:00Z');

  beforeEach(() => {
    vi.clearAllMocks();
    db.order.findUnique.mockResolvedValue({ declinedPartnerIds: [] });
    db.order.updateMany.mockResolvedValue({ count: 1 });
  });

  it('sets a fresh response deadline from the supplied clock', async () => {
    await offerOrderToPartner({ orderId: 'o-1', partnerId: 'p-1', now: NOW });

    const data = db.order.updateMany.mock.calls[0][0].data;
    expect(data.partnerResponseDueAt).toEqual(new Date(NOW.getTime() + PARTNER_RESPONSE_WINDOW_MS));
    expect(data.partnerAcceptedAt).toBeNull();
    expect(data.partnerRejectedAt).toBeNull();
    expect(data.partnerRejectReason).toBeNull();
  });

  it('records the previous shop so it is not offered the order again', async () => {
    db.order.findUnique.mockResolvedValue({ declinedPartnerIds: ['older-shop'] });

    await offerOrderToPartner({
      orderId: 'o-1',
      partnerId: 'p-2',
      previousPartnerId: 'p-1',
      now: NOW,
    });

    const data = db.order.updateMany.mock.calls[0][0].data;
    expect(data.declinedPartnerIds.set).toEqual(expect.arrayContaining(['older-shop', 'p-1']));
  });

  it('keeps the new shop out of the exclusion list', async () => {
    db.order.findUnique.mockResolvedValue({ declinedPartnerIds: ['p-2'] });

    await offerOrderToPartner({ orderId: 'o-1', partnerId: 'p-2', now: NOW });

    const data = db.order.updateMany.mock.calls[0][0].data;
    expect(data.declinedPartnerIds.set).not.toContain('p-2');
  });

  it('reports a loss when the order moved on underneath it', async () => {
    db.order.updateMany.mockResolvedValue({ count: 0 });

    const offered = await offerOrderToPartner({ orderId: 'o-1', partnerId: 'p-1', now: NOW });

    expect(offered).toBe(false);
  });

  it('does nothing when the order no longer exists', async () => {
    db.order.findUnique.mockResolvedValue(null);

    const offered = await offerOrderToPartner({ orderId: 'gone', partnerId: 'p-1', now: NOW });

    expect(offered).toBe(false);
    expect(db.order.updateMany).not.toHaveBeenCalled();
  });
});
