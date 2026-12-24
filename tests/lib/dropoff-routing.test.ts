import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  order: { findUnique: vi.fn(), findMany: vi.fn() },
  auditLog: { create: vi.fn() },
}));
const routing = vi.hoisted(() => ({ findPartnerForOrder: vi.fn(), offerOrderToPartner: vi.fn() }));
const notices = vi.hoisted(() => ({ sendPartnerNewOrderNotice: vi.fn() }));
const alerts = vi.hoisted(() => ({ raiseAdminAttention: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/partner-routing', () => routing);
vi.mock('@/lib/partner-order-notifications', () => notices);
vi.mock('@/lib/admin-alerts', () => alerts);

import { isDropoffOrder, routeOrderToShop, sweepOrdersWithoutShop } from '@/lib/dropoff';

const paidDropoff = {
  status: 'PAID_UNASSIGNED',
  paymentStatus: 'PAID',
  serviceType: 'LAUNDRY',
  pickupOption: 'PARTNER_DROPOFF',
  partnerId: null,
  declinedPartnerIds: [] as string[],
};

describe('isDropoffOrder', () => {
  it('is true only for laundry the customer drops off', () => {
    expect(isDropoffOrder({ serviceType: 'LAUNDRY', pickupOption: 'PARTNER_DROPOFF' })).toBe(true);
  });

  it.each([
    ['home pickup', { serviceType: 'LAUNDRY', pickupOption: 'HOME_PICKUP' }],
    ['an older order with no pickup option', { serviceType: 'LAUNDRY', pickupOption: null }],
    ['an on-site service', { serviceType: 'FUMIGATION', pickupOption: 'ON_SITE' }],
    [
      'a drop-off flag on a non-laundry order',
      { serviceType: 'FUMIGATION', pickupOption: 'PARTNER_DROPOFF' },
    ],
  ])('is false for %s', (_label, order) => {
    expect(isDropoffOrder(order)).toBe(false);
  });
});

describe('routeOrderToShop', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.order.findUnique.mockResolvedValue(paidDropoff);
    db.auditLog.create.mockResolvedValue({});
    routing.findPartnerForOrder.mockResolvedValue({
      id: 'partner-1',
      businessName: 'Sparkle Wash',
    });
    routing.offerOrderToPartner.mockResolvedValue(true);
    notices.sendPartnerNewOrderNotice.mockResolvedValue(true);
  });

  it('offers a paid drop-off order to the least-busy available shop and tells the shop', async () => {
    expect(await routeOrderToShop('order-1')).toBe(true);

    expect(routing.findPartnerForOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order-1', declinedPartnerIds: [] })
    );
    expect(routing.offerOrderToPartner).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order-1', partnerId: 'partner-1' })
    );
    expect(notices.sendPartnerNewOrderNotice).toHaveBeenCalledWith('order-1', expect.any(Date));
    expect(db.auditLog.create.mock.calls[0][0].data).toMatchObject({
      action: 'PARTNER_AUTO_ASSIGNED',
      entityId: 'order-1',
    });
  });

  it('says which shops have already had it', async () => {
    db.order.findUnique.mockResolvedValue({ ...paidDropoff, declinedPartnerIds: ['partner-9'] });

    await routeOrderToShop('order-1');

    expect(routing.findPartnerForOrder).toHaveBeenCalledWith(
      expect.objectContaining({ declinedPartnerIds: ['partner-9'] })
    );
  });

  it('tells the admins once when no shop is available', async () => {
    routing.findPartnerForOrder.mockResolvedValue(null);

    expect(await routeOrderToShop('order-1')).toBe(false);

    expect(alerts.raiseAdminAttention).toHaveBeenCalledWith('order-1', 'NO_PARTNER_FOR_DROPOFF');
    expect(routing.offerOrderToPartner).not.toHaveBeenCalled();
  });

  it('does nothing when the offer lost a race', async () => {
    routing.offerOrderToPartner.mockResolvedValue(false);

    expect(await routeOrderToShop('order-1')).toBe(false);
    expect(notices.sendPartnerNewOrderNotice).not.toHaveBeenCalled();
    expect(alerts.raiseAdminAttention).not.toHaveBeenCalled();
  });

  it.each([
    ['is a home pickup no rider has yet', { pickupOption: 'HOME_PICKUP' }],
    ['is not laundry', { serviceType: 'FUMIGATION', pickupOption: 'ON_SITE' }],
    ['is unpaid', { paymentStatus: 'PENDING' }],
    ['has moved on', { status: 'IN_CLEANING' }],
    ['already has a shop', { partnerId: 'partner-2' }],
  ])('leaves an order alone that %s', async (_label, patch) => {
    db.order.findUnique.mockResolvedValue({ ...paidDropoff, ...patch });

    expect(await routeOrderToShop('order-1')).toBe(false);
    expect(routing.findPartnerForOrder).not.toHaveBeenCalled();
    expect(alerts.raiseAdminAttention).not.toHaveBeenCalled();
  });

  it('leaves an order that does not exist alone', async () => {
    db.order.findUnique.mockResolvedValue(null);

    expect(await routeOrderToShop('missing')).toBe(false);
  });
});

describe('sweepOrdersWithoutShop', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.auditLog.create.mockResolvedValue({});
    routing.offerOrderToPartner.mockResolvedValue(true);
    notices.sendPartnerNewOrderNotice.mockResolvedValue(true);
  });

  it('looks only at paid laundry that is waiting for a shop', async () => {
    db.order.findMany.mockResolvedValue([]);

    await sweepOrdersWithoutShop();

    expect(db.order.findMany.mock.calls[0][0].where).toEqual({
      serviceType: 'LAUNDRY',
      paymentStatus: 'PAID',
      partnerId: null,
      OR: [{ status: 'PAID_UNASSIGNED', pickupOption: 'PARTNER_DROPOFF' }, { status: 'PICKED_UP' }],
    });
  });

  it('counts what it routed and what is still waiting', async () => {
    db.order.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
    db.order.findUnique.mockResolvedValue(paidDropoff);
    routing.findPartnerForOrder
      .mockResolvedValueOnce({ id: 'partner-1', businessName: 'Sparkle Wash' })
      .mockResolvedValueOnce(null);

    expect(await sweepOrdersWithoutShop()).toEqual({ examined: 2, routed: 1, stillWaiting: 1 });
    expect(alerts.raiseAdminAttention).toHaveBeenCalledWith('b', 'NO_PARTNER_FOR_DROPOFF');
  });
});
