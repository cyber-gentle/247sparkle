import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  order: { findMany: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn() },
  partner: { findMany: vi.fn() },
  auditLog: { create: vi.fn() },
}));
const notices = vi.hoisted(() => ({ sendPartnerNewOrderNotice: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
const alerts = vi.hoisted(() => ({ raiseAdminAttention: vi.fn() }));
vi.mock('@/lib/partner-order-notifications', () => notices);
vi.mock('@/lib/admin-alerts', () => alerts);

import { expirePartnerResponses } from '@/lib/partner-response-expiry';

const NOW = new Date('2026-12-06T12:00:00Z');

function overdueOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    status: 'PICKED_UP',
    partnerId: 'partner-silent',
    declinedPartnerIds: [],
    partnerResponseDueAt: new Date('2026-12-06T08:00:00Z'),
    ...overrides,
  };
}

describe('expirePartnerResponses', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.order.findMany.mockResolvedValue([]);
    db.order.updateMany.mockResolvedValue({ count: 1 });
    db.order.findUnique.mockResolvedValue({ declinedPartnerIds: [] });
    db.partner.findMany.mockResolvedValue([]);
    db.auditLog.create.mockResolvedValue({});
    notices.sendPartnerNewOrderNotice.mockResolvedValue(true);
  });

  it('asks only for unanswered routed orders past their deadline', async () => {
    await expirePartnerResponses(NOW);

    const where = db.order.findMany.mock.calls[0][0].where;
    expect(where.partnerAcceptedAt).toBeNull();
    expect(where.partnerRejectedAt).toBeNull();
    expect(where.partnerId).toEqual({ not: null });
    // either genuinely overdue, or never given a deadline at all
    expect(where.OR).toEqual([
      { partnerResponseDueAt: { lt: NOW } },
      { partnerResponseDueAt: null },
    ]);
    // Accepted orders must never be swept away from a partner.
    expect(where.status.in).toEqual(['PAID_UNASSIGNED', 'PICKED_UP']);
  });

  it('re-routes a lapsed order to the next shop and frees the silent one', async () => {
    db.order.findMany.mockResolvedValue([overdueOrder()]);
    db.partner.findMany.mockResolvedValue([
      { id: 'partner-next', businessName: 'Next Shop', _count: { assignedOrders: 0 } },
    ]);

    const result = await expirePartnerResponses(NOW);

    // the lapsed offer is withdrawn from the silent shop
    const release = db.order.updateMany.mock.calls[0][0];
    expect(release.data.partnerId).toBeNull();
    expect(release.data.partnerRejectReason).toBe('Response window lapsed');
    expect(release.data.partnerResponseDueAt).toBeNull();
    expect(release.data.declinedPartnerIds.set).toContain('partner-silent');

    // and re-offered with a fresh deadline
    const offer = db.order.updateMany.mock.calls[1][0];
    expect(offer.data.partnerId).toBe('partner-next');

    expect(result.rerouted).toBe(1);
    expect(result.unassigned).toBe(0);
    expect(alerts.raiseAdminAttention).not.toHaveBeenCalled();
    expect(db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'PARTNER_RESPONSE_EXPIRED' }),
      })
    );
  });

  it('never offers the order back to a shop that already let it lapse', async () => {
    db.order.findMany.mockResolvedValue([overdueOrder()]);
    db.partner.findMany.mockResolvedValue([]);

    await expirePartnerResponses(NOW);

    const partnerQuery = db.partner.findMany.mock.calls[0][0];
    expect(partnerQuery.where.id.notIn).toContain('partner-silent');
  });

  it('leaves the order unassigned for an admin when no shop is left', async () => {
    db.order.findMany.mockResolvedValue([overdueOrder()]);

    const result = await expirePartnerResponses(NOW);

    expect(result.unassigned).toBe(1);
    expect(result.rerouted).toBe(0);
    const audit = db.auditLog.create.mock.calls[0][0];
    expect(audit.data.changes).toContain('NO_AVAILABLE_PARTNER');
    // and the admins are told, because nothing else will surface it
    expect(alerts.raiseAdminAttention).toHaveBeenCalledWith('order-1', 'NO_PARTNER_AVAILABLE');
    // no second assignment attempt
    expect(db.order.updateMany).toHaveBeenCalledTimes(1);
  });

  it('asks for a drop-off shop, not a pickup one, when a drop-off order has nobody left', async () => {
    db.order.findMany.mockResolvedValue([
      { ...overdueOrder(), serviceType: 'LAUNDRY', pickupOption: 'PARTNER_DROPOFF' },
    ]);

    await expirePartnerResponses(NOW);

    expect(alerts.raiseAdminAttention).toHaveBeenCalledWith('order-1', 'NO_PARTNER_FOR_DROPOFF');
  });

  it('leaves an order alone when the partner accepts mid-sweep', async () => {
    db.order.findMany.mockResolvedValue([overdueOrder()]);
    // the conditional update matches nothing: they answered first
    db.order.updateMany.mockResolvedValue({ count: 0 });

    const result = await expirePartnerResponses(NOW);

    expect(result.skipped).toBe(1);
    expect(result.rerouted).toBe(0);
    expect(db.order.updateMany).toHaveBeenCalledTimes(1);
  });

  it('sweeps an order that was routed without any deadline', async () => {
    db.order.findMany.mockResolvedValue([overdueOrder({ partnerResponseDueAt: null })]);
    db.partner.findMany.mockResolvedValue([
      { id: 'partner-next', businessName: 'Next Shop', _count: { assignedOrders: 0 } },
    ]);

    const result = await expirePartnerResponses(NOW);

    // otherwise NULL < now() is never true and this order would wait forever
    expect(result.rerouted).toBe(1);
    const release = db.order.updateMany.mock.calls[0][0];
    expect(release.data.partnerRejectReason).toBe('No response window recorded');
  });

  it('does nothing at all when no order is overdue', async () => {
    const result = await expirePartnerResponses(NOW);

    expect(result).toEqual({ examined: 0, rerouted: 0, unassigned: 0, skipped: 0 });
    expect(db.order.updateMany).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it('tells the new shop the order arrived', async () => {
    db.order.findMany.mockResolvedValue([overdueOrder()]);
    db.partner.findMany.mockResolvedValue([
      { id: 'partner-next', businessName: 'Next Shop', _count: { assignedOrders: 0 } },
    ]);

    await expirePartnerResponses(NOW);

    expect(notices.sendPartnerNewOrderNotice).toHaveBeenCalledWith('order-1', NOW);
  });
});
