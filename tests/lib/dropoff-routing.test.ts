import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  order: { findUnique: vi.fn(), findMany: vi.fn() },
  auditLog: { create: vi.fn() },
}));
const routing = vi.hoisted(() => ({ findNextPartner: vi.fn(), offerOrderToPartner: vi.fn() }));
const notices = vi.hoisted(() => ({ sendPartnerNewOrderNotice: vi.fn() }));
const alerts = vi.hoisted(() => ({ raiseAdminAttention: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/partner-routing', () => routing);
vi.mock('@/lib/partner-order-notifications', () => notices);
vi.mock('@/lib/admin-alerts', () => alerts);

import { isDropoffOrder, routeDropoffOrder, sweepUnroutedDropoffs } from '@/lib/dropoff';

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

describe('routeDropoffOrder', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.order.findUnique.mockResolvedValue(paidDropoff);
    db.auditLog.create.mockResolvedValue({});
    routing.findNextPartner.mockResolvedValue({ id: 'partner-1', businessName: 'Sparkle Wash' });
    routing.offerOrderToPartner.mockResolvedValue(true);
    notices.sendPartnerNewOrderNotice.mockResolvedValue(true);
  });

  it('offers a paid drop-off order to the least-busy available shop and tells the shop', async () => {
    expect(await routeDropoffOrder('order-1')).toBe(true);

    expect(routing.findNextPartner).toHaveBeenCalledWith({ excludeIds: [] });
    expect(routing.offerOrderToPartner).toHaveBeenCalledWith({
      orderId: 'order-1',
      partnerId: 'partner-1',
    });
    expect(notices.sendPartnerNewOrderNotice).toHaveBeenCalledWith('order-1');
    expect(db.auditLog.create.mock.calls[0][0].data).toMatchObject({
      action: 'PARTNER_AUTO_ASSIGNED',
      entityId: 'order-1',
    });
  });

  it('never offers it back to a shop that already declined', async () => {
    db.order.findUnique.mockResolvedValue({ ...paidDropoff, declinedPartnerIds: ['partner-9'] });

    await routeDropoffOrder('order-1');

    expect(routing.findNextPartner).toHaveBeenCalledWith({ excludeIds: ['partner-9'] });
  });

  it('tells the admins once when no shop is available', async () => {
    routing.findNextPartner.mockResolvedValue(null);

    expect(await routeDropoffOrder('order-1')).toBe(false);

    expect(alerts.raiseAdminAttention).toHaveBeenCalledWith('order-1', 'NO_PARTNER_FOR_DROPOFF');
    expect(routing.offerOrderToPartner).not.toHaveBeenCalled();
  });

  it('does nothing when the offer lost a race', async () => {
    routing.offerOrderToPartner.mockResolvedValue(false);

    expect(await routeDropoffOrder('order-1')).toBe(false);
    expect(notices.sendPartnerNewOrderNotice).not.toHaveBeenCalled();
    expect(alerts.raiseAdminAttention).not.toHaveBeenCalled();
  });

  it.each([
    ['is not a drop-off', { pickupOption: 'HOME_PICKUP' }],
    ['is unpaid', { paymentStatus: 'PENDING' }],
    ['has moved on', { status: 'IN_CLEANING' }],
    ['already has a shop', { partnerId: 'partner-2' }],
  ])('leaves an order alone that %s', async (_label, patch) => {
    db.order.findUnique.mockResolvedValue({ ...paidDropoff, ...patch });

    expect(await routeDropoffOrder('order-1')).toBe(false);
    expect(routing.findNextPartner).not.toHaveBeenCalled();
    expect(alerts.raiseAdminAttention).not.toHaveBeenCalled();
  });

  it('leaves an order that does not exist alone', async () => {
    db.order.findUnique.mockResolvedValue(null);

    expect(await routeDropoffOrder('missing')).toBe(false);
  });
});

describe('sweepUnroutedDropoffs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.auditLog.create.mockResolvedValue({});
    routing.offerOrderToPartner.mockResolvedValue(true);
    notices.sendPartnerNewOrderNotice.mockResolvedValue(true);
  });

  it('looks only at paid, unrouted drop-off laundry', async () => {
    db.order.findMany.mockResolvedValue([]);

    await sweepUnroutedDropoffs();

    expect(db.order.findMany.mock.calls[0][0].where).toEqual({
      status: 'PAID_UNASSIGNED',
      serviceType: 'LAUNDRY',
      pickupOption: 'PARTNER_DROPOFF',
      paymentStatus: 'PAID',
      partnerId: null,
    });
  });

  it('counts what it routed and what is still waiting', async () => {
    db.order.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
    db.order.findUnique.mockResolvedValue(paidDropoff);
    routing.findNextPartner
      .mockResolvedValueOnce({ id: 'partner-1', businessName: 'Sparkle Wash' })
      .mockResolvedValueOnce(null);

    expect(await sweepUnroutedDropoffs()).toEqual({ examined: 2, routed: 1, stillWaiting: 1 });
    expect(alerts.raiseAdminAttention).toHaveBeenCalledWith('b', 'NO_PARTNER_FOR_DROPOFF');
  });
});
