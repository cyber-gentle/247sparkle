import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  customer: { findUnique: vi.fn() },
  order: { findFirst: vi.fn() },
  cancellationRequest: { create: vi.fn(), findUnique: vi.fn(), update: vi.fn(), findMany: vi.fn() },
  auditLog: { create: vi.fn() },
}));
const auth = vi.hoisted(() => ({ requireRole: vi.fn() }));
const integrity = vi.hoisted(() => ({ transitionPaidOrder: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/api-auth', () => auth);
vi.mock('@/lib/api-rate-limit', () => ({
  RATE_LIMIT_POLICIES: { mutation: {} },
  rateLimitRequest: vi.fn().mockResolvedValue(null),
}));
vi.mock('@/lib/order-integrity', () => integrity);

import { POST } from '@/app/api/orders/[id]/cancellation/route';
import { PUT } from '@/app/api/admin/cancellations/[id]/route';

function post(body: unknown) {
  return new NextRequest('http://localhost/api/orders/order-1/cancellation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
function put(body: unknown) {
  return new NextRequest('http://localhost/api/admin/cancellations/req-1', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
const orderParams = { params: Promise.resolve({ id: 'order-1' }) };
const requestParams = { params: Promise.resolve({ id: 'req-1' }) };

const REASON = 'The pickup was never made and I no longer need the service.';

describe('customer cancellation requests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.requireRole.mockResolvedValue({
      ok: true,
      session: { userId: 'customer-user', role: 'CUSTOMER' },
    });
    db.customer.findUnique.mockResolvedValue({ id: 'customer-1' });
    db.order.findFirst.mockResolvedValue({
      id: 'order-1',
      status: 'RIDER_ASSIGNED',
      paymentStatus: 'PAID',
      cancellation: null,
    });
    db.cancellationRequest.create.mockResolvedValue({ id: 'req-1', status: 'PENDING' });
    db.auditLog.create.mockResolvedValue({});
  });

  it('requires a meaningful reason', async () => {
    const response = await POST(post({ type: 'CANCEL', reason: 'no' }), orderParams);
    expect(response.status).toBe(400);
    expect(db.cancellationRequest.create).not.toHaveBeenCalled();
  });

  it('creates one request for the customer to review by admin', async () => {
    const response = await POST(post({ type: 'CANCEL', reason: REASON }), orderParams);
    expect(response.status).toBe(201);
    expect(db.cancellationRequest.create.mock.calls[0][0].data).toMatchObject({
      orderId: 'order-1',
      customerId: 'customer-1',
      type: 'CANCEL',
    });
    // The order itself is untouched until an admin decides.
    expect(db.order.findFirst).toHaveBeenCalled();
  });

  it('refuses duplicate requests and finished orders', async () => {
    db.order.findFirst.mockResolvedValue({
      id: 'order-1',
      status: 'RIDER_ASSIGNED',
      cancellation: { id: 'existing' },
    });
    expect((await POST(post({ type: 'CANCEL', reason: REASON }), orderParams)).status).toBe(409);

    db.order.findFirst.mockResolvedValue({
      id: 'order-1',
      status: 'COMPLETED',
      cancellation: null,
    });
    expect((await POST(post({ type: 'REFUND', reason: REASON }), orderParams)).status).toBe(409);
  });

  it("returns 404 for someone else's order", async () => {
    db.order.findFirst.mockResolvedValue(null);
    expect((await POST(post({ type: 'CANCEL', reason: REASON }), orderParams)).status).toBe(404);
  });
});

describe('admin cancellation decisions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    auth.requireRole.mockResolvedValue({
      ok: true,
      session: { userId: 'admin-1', role: 'ADMIN' },
    });
    db.cancellationRequest.findUnique.mockResolvedValue({
      id: 'req-1',
      orderId: 'order-1',
      type: 'CANCEL',
      status: 'PENDING',
      adminNote: null,
      order: { id: 'order-1', status: 'PICKED_UP', paymentStatus: 'PAID' },
    });
    db.cancellationRequest.update.mockResolvedValue({ id: 'req-1' });
    db.auditLog.create.mockResolvedValue({});
    integrity.transitionPaidOrder.mockResolvedValue({ id: 'order-1', status: 'CANCELLED' });
  });

  it('approving a cancellation moves the order to CANCELLED', async () => {
    const response = await PUT(put({ action: 'APPROVE' }), requestParams);
    expect(response.status).toBe(200);
    expect(integrity.transitionPaidOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'order-1', nextStatus: 'CANCELLED' })
    );
    expect(db.cancellationRequest.update.mock.calls[0][0].data.status).toBe('APPROVED');
  });

  it('does not cancel an order that moved too far, without lying about status', async () => {
    integrity.transitionPaidOrder.mockResolvedValue(null);
    expect((await PUT(put({ action: 'APPROVE' }), requestParams)).status).toBe(409);
    expect(db.cancellationRequest.update).not.toHaveBeenCalled();
  });

  it('refund approval records approval but does not claim money returned', async () => {
    db.cancellationRequest.findUnique.mockResolvedValue({
      id: 'req-1',
      orderId: 'order-1',
      type: 'REFUND',
      status: 'PENDING',
      adminNote: null,
      order: { id: 'order-1', status: 'COMPLETED', paymentStatus: 'PAID' },
    });

    const response = await PUT(put({ action: 'APPROVE', refundAmount: 3500 }), requestParams);

    expect(response.status).toBe(200);
    const data = db.cancellationRequest.update.mock.calls[0][0].data;
    expect(data.status).toBe('APPROVED');
    expect(data.refundAmount).toBe(3500);
    expect(data).not.toHaveProperty('status', 'COMPLETED');
  });

  it('MARK_REFUNDED only works on an approved refund', async () => {
    expect((await PUT(put({ action: 'MARK_REFUNDED' }), requestParams)).status).toBe(409);

    db.cancellationRequest.findUnique.mockResolvedValue({
      id: 'req-1',
      orderId: 'order-1',
      type: 'REFUND',
      status: 'APPROVED',
      adminNote: null,
      order: { id: 'order-1', status: 'COMPLETED', paymentStatus: 'PAID' },
    });
    const response = await PUT(
      put({ action: 'MARK_REFUNDED', refundReference: 'refund-123' }),
      requestParams
    );
    expect(response.status).toBe(200);
    expect(db.cancellationRequest.update.mock.calls[0][0].data).toMatchObject({
      status: 'COMPLETED',
      refundReference: 'refund-123',
    });
  });

  it('declining requires a pending request', async () => {
    db.cancellationRequest.findUnique.mockResolvedValue({
      id: 'req-1',
      orderId: 'order-1',
      type: 'CANCEL',
      status: 'APPROVED',
      order: { id: 'order-1', status: 'CANCELLED', paymentStatus: 'PAID' },
    });
    expect((await PUT(put({ action: 'DECLINE' }), requestParams)).status).toBe(409);
  });
});
