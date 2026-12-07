import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  partner: { findUnique: vi.fn(), findFirst: vi.fn() },
  order: { findFirst: vi.fn(), updateMany: vi.fn() },
  auditLog: { create: vi.fn() },
}));
const auth = vi.hoisted(() => ({ requireRole: vi.fn() }));
const notifications = vi.hoisted(() => ({ notifyOrderStatusChange: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/api-auth', () => auth);
vi.mock('@/lib/api-rate-limit', () => ({
  RATE_LIMIT_POLICIES: { mutation: {} },
  rateLimitRequest: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/lib/order-notifications', () => notifications);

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
    });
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
    db.partner.findFirst.mockResolvedValue({ id: 'partner-2' });

    const response = await PUT(put({ action: 'DECLINE' }), params);

    expect(response.status).toBe(200);
    const first = db.order.updateMany.mock.calls[0][0];
    expect(first.data).toMatchObject({ partnerId: null });
    // Re-route write targets the now-unassigned order.
    const reroute = db.order.updateMany.mock.calls[1][0];
    expect(reroute.where).toEqual({ id: 'order-1', partnerId: null });
    expect(reroute.data.partnerId).toBe('partner-2');
    expect(reroute.data.partnerResponseDueAt).toBeInstanceOf(Date);
  });

  it('declines without a replacement when no shop is available', async () => {
    db.partner.findFirst.mockResolvedValue(null);
    const response = await PUT(put({ action: 'DECLINE' }), params);
    expect(response.status).toBe(200);
    expect(db.order.updateMany).toHaveBeenCalledTimes(1);
  });

  it('cannot decline after accepting', async () => {
    db.order.updateMany.mockResolvedValue({ count: 0 });
    const response = await PUT(put({ action: 'DECLINE' }), params);
    expect(response.status).toBe(409);
  });
});
