import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ order: { findUnique: vi.fn() } }));
const provider = vi.hoisted(() => ({ verifyPayment: vi.fn() }));
const payments = vi.hoisted(() => ({ confirmOrderPayment: vi.fn() }));
vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/paystack', () => provider);
vi.mock('@/lib/payments', () => payments);
vi.mock('@/lib/api-rate-limit', () => ({
  RATE_LIMIT_POLICIES: { paymentVerification: {} },
  rateLimitRequest: vi.fn().mockResolvedValue(null),
}));
import { POST } from '@/app/api/payment/verify/[reference]/route';

const record = {
  id: 'order-1',
  serviceType: 'LAUNDRY',
  status: 'RIDER_ASSIGNED',
  paymentStatus: 'PAID',
  totalAmount: 5000,
  totalKobo: 500000,
  customer: { userId: 'customer-user' },
  riderId: 'secret-rider',
  paystackCheckoutUrl: 'secret-checkout',
};
function request(role = 'CUSTOMER', id = 'customer-user') {
  return new NextRequest('http://localhost/api/payment/verify/ref-1', {
    method: 'POST',
    headers: { 'x-user-id': id, 'x-user-email': 'person@example.test', 'x-user-role': role },
  });
}
const params = { params: Promise.resolve({ reference: 'ref-1' }) };

describe('payment verification response privacy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  it('sanitizes the already-paid response for customers', async () => {
    db.order.findUnique.mockResolvedValue(record);
    const response = await POST(request(), params);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.order).toEqual({
      id: 'order-1',
      serviceType: 'LAUNDRY',
      status: 'IN_PROGRESS',
      paymentStatus: 'PAID',
      totalAmount: 5000,
    });
    expect(JSON.stringify(body)).not.toMatch(/RIDER_ASSIGNED|secret-rider|secret-checkout/);
  });
  it('sanitizes the newly verified response for customers', async () => {
    db.order.findUnique.mockResolvedValue({ ...record, paymentStatus: 'UNPAID' });
    provider.verifyPayment.mockResolvedValue({
      status: true,
      data: { status: 'success', amount: 500000, currency: 'NGN' },
    });
    payments.confirmOrderPayment.mockResolvedValue({ ok: true, order: record });
    const response = await POST(request(), params);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.order.status).toBe('IN_PROGRESS');
    expect(body.order.paymentStatus).toBe('PAID');
    expect(body.order).not.toHaveProperty('riderId');
    expect(body.order).not.toHaveProperty('paystackCheckoutUrl');
  });
  it('preserves operational data for administrators', async () => {
    db.order.findUnique.mockResolvedValue(record);
    const response = await POST(request('ADMIN', 'admin-user'), params);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.order.status).toBe('RIDER_ASSIGNED');
    expect(body.order.riderId).toBe('secret-rider');
  });
  it('rejects another customer', async () => {
    db.order.findUnique.mockResolvedValue(record);
    const response = await POST(request('CUSTOMER', 'other-user'), params);
    expect(response.status).toBe(403);
  });
});
