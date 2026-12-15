import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  partner: { findUnique: vi.fn() },
  order: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
  auditLog: { create: vi.fn() },
}));
const auth = vi.hoisted(() => ({ requireRole: vi.fn() }));
const integrity = vi.hoisted(() => ({ transitionPaidOrder: vi.fn() }));
const notifications = vi.hoisted(() => ({
  notifyOrderStatusChange: vi.fn(),
  sendDropoffInstructions: vi.fn(),
}));
const riderRouting = vi.hoisted(() => ({ autoAssignReturnRider: vi.fn() }));
const routing = vi.hoisted(() => ({ findNextPartner: vi.fn(), offerOrderToPartner: vi.fn() }));
const partnerNotices = vi.hoisted(() => ({ sendPartnerNewOrderNotice: vi.fn() }));
const alerts = vi.hoisted(() => ({ raiseAdminAttention: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/api-auth', () => auth);
vi.mock('@/lib/api-rate-limit', () => ({
  RATE_LIMIT_POLICIES: { mutation: {} },
  rateLimitRequest: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/lib/order-integrity', () => integrity);
vi.mock('@/lib/order-notifications', () => notifications);
vi.mock('@/lib/rider-routing', () => riderRouting);
vi.mock('@/lib/partner-routing', () => routing);
vi.mock('@/lib/partner-order-notifications', () => partnerNotices);
vi.mock('@/lib/admin-alerts', () => alerts);

import { PUT as received } from '@/app/api/partner/orders/[id]/received/route';
import { PUT as collected } from '@/app/api/partner/orders/[id]/collected/route';
import { PUT as ready } from '@/app/api/partner/orders/[id]/ready/route';
import { PUT as respond } from '@/app/api/partner/orders/[id]/accept/route';
import { GET as listOrders } from '@/app/api/partner/orders/route';

const params = { params: Promise.resolve({ id: 'order-1' }) };
const req = (path: string, body?: unknown) =>
  new NextRequest(`http://localhost/api/partner/orders/order-1/${path}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });

const dropoff = (patch: Record<string, unknown> = {}) => ({
  id: 'order-1',
  partnerId: 'partner-1',
  status: 'PAID_UNASSIGNED',
  serviceType: 'LAUNDRY',
  pickupOption: 'PARTNER_DROPOFF',
  partnerAcceptedAt: new Date(),
  ...patch,
});

beforeEach(() => {
  vi.clearAllMocks();
  auth.requireRole.mockResolvedValue({
    ok: true,
    session: { userId: 'partner-user', role: 'PARTNER' },
  });
  db.partner.findUnique.mockResolvedValue({ id: 'partner-1', approvalStatus: 'APPROVED' });
  integrity.transitionPaidOrder.mockResolvedValue({ id: 'order-1', status: 'IN_CLEANING' });
  riderRouting.autoAssignReturnRider.mockResolvedValue({ assigned: false });
  notifications.sendDropoffInstructions.mockResolvedValue(true);
  db.order.updateMany.mockResolvedValue({ count: 1 });
  db.auditLog.create.mockResolvedValue({});
});

describe('PUT /api/partner/orders/[id]/received', () => {
  it('moves an accepted drop-off into cleaning and tells the customer', async () => {
    db.order.findUnique.mockResolvedValue(dropoff());

    const response = await received(req('received'), params);

    expect(response.status).toBe(200);
    expect(integrity.transitionPaidOrder).toHaveBeenCalledWith({
      orderId: 'order-1',
      currentStatus: 'PAID_UNASSIGNED',
      nextStatus: 'IN_CLEANING',
      actorUserId: 'partner-user',
    });
    expect(notifications.notifyOrderStatusChange).toHaveBeenCalledWith('order-1', 'IN_CLEANING');
  });

  it('refuses until the shop has accepted, because that is when the customer is told where to go', async () => {
    db.order.findUnique.mockResolvedValue(dropoff({ partnerAcceptedAt: null }));

    const response = await received(req('received'), params);

    expect(response.status).toBe(409);
    expect(integrity.transitionPaidOrder).not.toHaveBeenCalled();
  });

  it("refuses another shop's order", async () => {
    db.order.findUnique.mockResolvedValue(dropoff({ partnerId: 'partner-2' }));

    expect((await received(req('received'), params)).status).toBe(403);
    expect(integrity.transitionPaidOrder).not.toHaveBeenCalled();
  });

  it('refuses an order that is not a drop-off', async () => {
    db.order.findUnique.mockResolvedValue(dropoff({ pickupOption: 'HOME_PICKUP' }));

    expect((await received(req('received'), params)).status).toBe(409);
    expect(integrity.transitionPaidOrder).not.toHaveBeenCalled();
  });

  it('refuses an order that is no longer waiting for the customer', async () => {
    db.order.findUnique.mockResolvedValue(dropoff({ status: 'IN_CLEANING' }));

    expect((await received(req('received'), params)).status).toBe(409);
  });

  it('answers 409 when the order changed underneath it', async () => {
    db.order.findUnique.mockResolvedValue(dropoff());
    integrity.transitionPaidOrder.mockResolvedValue(null);

    expect((await received(req('received'), params)).status).toBe(409);
    expect(notifications.notifyOrderStatusChange).not.toHaveBeenCalled();
  });

  it('is for shops only', async () => {
    auth.requireRole.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 }),
    });

    expect((await received(req('received'), params)).status).toBe(403);
  });
});

describe('PUT /api/partner/orders/[id]/ready for a drop-off', () => {
  beforeEach(() => {
    integrity.transitionPaidOrder.mockResolvedValue({ id: 'order-1', status: 'OUT_FOR_DELIVERY' });
  });

  it('tells the customer to collect it and never goes looking for a rider', async () => {
    db.order.findUnique.mockResolvedValue(dropoff({ status: 'IN_CLEANING' }));

    const response = await ready(req('ready'), params);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.returnDelivery).toBe('CUSTOMER_COLLECTS');
    expect(notifications.notifyOrderStatusChange).toHaveBeenCalledWith(
      'order-1',
      'OUT_FOR_DELIVERY'
    );
    expect(riderRouting.autoAssignReturnRider).not.toHaveBeenCalled();
  });

  it('still looks for a return rider on a home-pickup order', async () => {
    db.order.findUnique.mockResolvedValue(
      dropoff({ status: 'IN_CLEANING', pickupOption: 'HOME_PICKUP' })
    );

    await ready(req('ready'), params);

    expect(riderRouting.autoAssignReturnRider).toHaveBeenCalledWith('order-1');
    expect(notifications.notifyOrderStatusChange).not.toHaveBeenCalled();
  });
});

describe('PUT /api/partner/orders/[id]/collected', () => {
  beforeEach(() => {
    integrity.transitionPaidOrder.mockResolvedValue({ id: 'order-1', status: 'COMPLETED' });
  });

  it('completes the order when the customer has taken their items', async () => {
    db.order.findUnique.mockResolvedValue(dropoff({ status: 'OUT_FOR_DELIVERY' }));

    const response = await collected(req('collected'), params);

    expect(response.status).toBe(200);
    expect(integrity.transitionPaidOrder).toHaveBeenCalledWith({
      orderId: 'order-1',
      currentStatus: 'OUT_FOR_DELIVERY',
      nextStatus: 'COMPLETED',
      actorUserId: 'partner-user',
    });
    expect(notifications.notifyOrderStatusChange).toHaveBeenCalledWith('order-1', 'COMPLETED');
  });

  it.each([
    ['not marked ready yet', { status: 'IN_CLEANING' }, 409],
    ['not a drop-off', { status: 'OUT_FOR_DELIVERY', pickupOption: 'HOME_PICKUP' }, 409],
    ["another shop's", { status: 'OUT_FOR_DELIVERY', partnerId: 'partner-2' }, 403],
  ])('refuses an order that is %s', async (_label, patch, status) => {
    db.order.findUnique.mockResolvedValue(dropoff(patch));

    expect((await collected(req('collected'), params)).status).toBe(status);
    expect(integrity.transitionPaidOrder).not.toHaveBeenCalled();
  });
});

describe('PUT /api/partner/orders/[id]/accept for a drop-off', () => {
  const awaiting = {
    id: 'order-1',
    status: 'PAID_UNASSIGNED',
    serviceType: 'LAUNDRY',
    pickupOption: 'PARTNER_DROPOFF',
    partnerAcceptedAt: null,
    partnerRejectedAt: null,
    declinedPartnerIds: [],
  };
  beforeEach(() => {
    db.order.findFirst.mockResolvedValue(awaiting);
    routing.findNextPartner.mockResolvedValue(null);
    routing.offerOrderToPartner.mockResolvedValue(true);
  });

  it('can be accepted straight after payment, and only then is the customer told where to go', async () => {
    const response = await respond(req('accept', { action: 'ACCEPT' }), params);

    expect(response.status).toBe(200);
    expect(notifications.sendDropoffInstructions).toHaveBeenCalledWith('order-1');
  });

  it('does not send drop-off instructions for an ordinary order', async () => {
    db.order.findFirst.mockResolvedValue({
      ...awaiting,
      status: 'PICKED_UP',
      pickupOption: 'HOME_PICKUP',
    });

    await respond(req('accept', { action: 'ACCEPT' }), params);

    expect(notifications.sendDropoffInstructions).not.toHaveBeenCalled();
  });

  it('is not answerable for a home-pickup order still waiting for a rider', async () => {
    db.order.findFirst.mockResolvedValue({ ...awaiting, pickupOption: 'HOME_PICKUP' });

    expect((await respond(req('accept', { action: 'ACCEPT' }), params)).status).toBe(409);
  });

  it('asks the admins for a shop when the last shop declines', async () => {
    const response = await respond(req('accept', { action: 'DECLINE', reason: 'Full' }), params);

    expect(response.status).toBe(200);
    expect(alerts.raiseAdminAttention).toHaveBeenCalledWith('order-1', 'NO_PARTNER_FOR_DROPOFF');
  });
});

describe('GET /api/partner/orders for drop-off orders', () => {
  const row = (id: string, patch: Record<string, unknown>) => ({
    id,
    status: 'PAID_UNASSIGNED',
    serviceType: 'LAUNDRY',
    paymentStatus: 'PAID',
    pickupOption: 'PARTNER_DROPOFF',
    totalAmount: 1000,
    createdAt: new Date('2026-12-14T10:00:00Z'),
    partnerAcceptedAt: null,
    customer: { user: { fullName: 'Ada', phone: '0801' } },
    items: [],
    rider: null,
    ...patch,
  });

  it('shows the shop the steps that are theirs, and only those', async () => {
    db.partner.findUnique.mockResolvedValue({ id: 'partner-1' });
    db.order.findMany.mockResolvedValue([
      row('awaiting-answer', {}),
      row('awaiting-customer', { partnerAcceptedAt: new Date() }),
      row('ready', { status: 'OUT_FOR_DELIVERY', partnerAcceptedAt: new Date() }),
      // A home-pickup order out for delivery is a rider's business, not the shop's.
      row('rider-leg', { status: 'OUT_FOR_DELIVERY', pickupOption: 'HOME_PICKUP' }),
    ]);

    const data = await (
      await listOrders(new NextRequest('http://localhost/api/partner/orders'))
    ).json();
    const active = Object.fromEntries(data.activeOrders.map((o: any) => [o.id, o]));

    expect(Object.keys(active).sort()).toEqual(['awaiting-answer', 'awaiting-customer', 'ready']);
    expect(active['awaiting-answer']).toMatchObject({ isDropoff: true, canMarkReceived: false });
    expect(active['awaiting-customer']).toMatchObject({
      canMarkReceived: true,
      canHandOver: false,
    });
    expect(active['ready']).toMatchObject({ canHandOver: true, canMarkReceived: false });
    expect(data.orderHistory.map((o: any) => o.id)).toEqual(['rider-leg']);
  });
});
