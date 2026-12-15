import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  partner: { findUnique: vi.fn(), findFirst: vi.fn() },
  order: { findFirst: vi.fn(), updateMany: vi.fn() },
  auditLog: { create: vi.fn() },
}));
const auth = vi.hoisted(() => ({ requireRole: vi.fn() }));
const notifications = vi.hoisted(() => ({ notifyOrderStatusChange: vi.fn() }));
const routing = vi.hoisted(() => ({
  findNextPartner: vi.fn(),
  offerOrderToPartner: vi.fn(),
}));
const partnerNotices = vi.hoisted(() => ({ sendPartnerNewOrderNotice: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/api-auth', () => auth);
vi.mock('@/lib/api-rate-limit', () => ({
  RATE_LIMIT_POLICIES: { mutation: {} },
  rateLimitRequest: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/lib/order-notifications', () => notifications);
const alerts = vi.hoisted(() => ({ raiseAdminAttention: vi.fn() }));
vi.mock('@/lib/partner-routing', () => routing);
vi.mock('@/lib/admin-alerts', () => alerts);
vi.mock('@/lib/partner-order-notifications', () => partnerNotices);

import { PUT } from '@/app/api/partner/orders/[id]/accept/route';

function put(body: unknown) {
  return new NextRequest('http://localhost/api/partner/orders/order-1/accept', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
const params = { params: Promise.resolve({ id: 'order-1' }) };

describe('PUT /api/partner/orders/[id]/accept', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.requireRole.mockResolvedValue({
      ok: true,
      session: { userId: 'partner-user', role: 'PARTNER' },
    });
    db.partner.findUnique.mockResolvedValue({ id: 'partner-1', approvalStatus: 'APPROVED' });
    db.order.findFirst.mockResolvedValue({
      id: 'order-1',
      status: 'PICKED_UP',
      partnerAcceptedAt: null,
      partnerRejectedAt: null,
      declinedPartnerIds: [],
    });
    routing.findNextPartner.mockResolvedValue(null);
    routing.offerOrderToPartner.mockResolvedValue(true);
    partnerNotices.sendPartnerNewOrderNotice.mockResolvedValue(true);
    db.order.updateMany.mockResolvedValue({ count: 1 });
    db.auditLog.create.mockResolvedValue({});
  });

  it('rejects unapproved partners', async () => {
    db.partner.findUnique.mockResolvedValue({ id: 'partner-1', approvalStatus: 'PENDING' });
    expect((await PUT(put({ action: 'ACCEPT' }), params)).status).toBe(403);
    expect(db.order.updateMany).not.toHaveBeenCalled();
  });

  it("cannot act on another partner's order", async () => {
    db.order.findFirst.mockResolvedValue(null);
    expect((await PUT(put({ action: 'ACCEPT' }), params)).status).toBe(404);
  });

  it('accepts and stamps the acceptance time', async () => {
    const response = await PUT(put({ action: 'ACCEPT' }), params);
    expect(response.status).toBe(200);
    const data = db.order.updateMany.mock.calls[0][0].data;
    expect(data.partnerAcceptedAt).toBeInstanceOf(Date);
    expect(data.partnerResponseDueAt).toBeNull();
  });

  it('refuses to accept twice', async () => {
    db.order.updateMany.mockResolvedValue({ count: 0 });
    expect((await PUT(put({ action: 'ACCEPT' }), params)).status).toBe(409);
  });

  it('declines, unassigns and re-routes to the next available shop', async () => {
    routing.findNextPartner.mockResolvedValue({ id: 'partner-2', businessName: 'Shop Two' });

    const response = await PUT(put({ action: 'DECLINE', reason: 'Fully booked' }), params);

    expect(response.status).toBe(200);
    const release = db.order.updateMany.mock.calls[0][0];
    expect(release.data).toMatchObject({ partnerId: null });
    // the reason the shop gave is kept on the order for the admin
    expect(release.data.partnerRejectReason).toBe('Fully booked');

    // re-routing goes through the shared helper, excluding the declining shop
    expect(routing.findNextPartner).toHaveBeenCalledWith({ excludeIds: ['partner-1'] });
    expect(routing.offerOrderToPartner).toHaveBeenCalledWith({
      orderId: 'order-1',
      partnerId: 'partner-2',
      previousPartnerId: null,
    });
    // handed on to another shop, so no admin attention is needed
    expect(alerts.raiseAdminAttention).not.toHaveBeenCalled();
  });

  it('rejects a decline that gives no reason', async () => {
    const response = await PUT(put({ action: 'DECLINE' }), params);

    expect(response.status).toBe(400);
    expect(db.order.updateMany).not.toHaveBeenCalled();
  });

  it('rejects a decline whose reason is only whitespace', async () => {
    const response = await PUT(put({ action: 'DECLINE', reason: '   ' }), params);

    expect(response.status).toBe(400);
    expect(db.order.updateMany).not.toHaveBeenCalled();
  });

  it('never offers the order back to a shop that already had it', async () => {
    db.order.findFirst.mockResolvedValue({
      id: 'order-1',
      status: 'PICKED_UP',
      partnerAcceptedAt: null,
      partnerRejectedAt: null,
      declinedPartnerIds: ['partner-old'],
    });

    await PUT(put({ action: 'DECLINE', reason: 'Too busy' }), params);

    expect(routing.findNextPartner).toHaveBeenCalledWith({
      excludeIds: ['partner-old', 'partner-1'],
    });
  });

  it('declines without a replacement when no shop is available', async () => {
    routing.findNextPartner.mockResolvedValue(null);
    const response = await PUT(put({ action: 'DECLINE', reason: 'Full' }), params);
    expect(response.status).toBe(200);
    expect(routing.offerOrderToPartner).not.toHaveBeenCalled();
    // only the release write happened
    expect(db.order.updateMany).toHaveBeenCalledTimes(1);
    // nobody is left, so an admin is told to route it
    expect(alerts.raiseAdminAttention).toHaveBeenCalledWith('order-1', 'NO_PARTNER_AVAILABLE');
  });

  it('cannot decline after accepting', async () => {
    db.order.updateMany.mockResolvedValue({ count: 0 });
    const response = await PUT(put({ action: 'DECLINE', reason: 'Changed my mind' }), params);
    expect(response.status).toBe(409);
  });

  it('keeps accepting free of any decline reason', async () => {
    const response = await PUT(put({ action: 'ACCEPT' }), params);

    expect(response.status).toBe(200);
    expect(db.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ partnerAcceptedAt: expect.any(Date) }),
      })
    );
  });
});
