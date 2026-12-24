import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  order: {
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  auditLog: { create: vi.fn() },
  $transaction: vi.fn(),
}));

const authLib = vi.hoisted(() => ({
  requireRole: vi.fn(),
}));

const rateLimitLib = vi.hoisted(() => ({
  rateLimitRequest: vi.fn().mockResolvedValue(null),
  RATE_LIMIT_POLICIES: { mutation: {} },
}));

const paystack = vi.hoisted(() => ({ initializePayment: vi.fn(), verifyPayment: vi.fn() }));
const paymentConfirmation = vi.hoisted(() => vi.fn());

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/api-auth', () => ({ requireRole: authLib.requireRole }));
vi.mock('@/lib/api-rate-limit', () => ({
  rateLimitRequest: rateLimitLib.rateLimitRequest,
  RATE_LIMIT_POLICIES: rateLimitLib.RATE_LIMIT_POLICIES,
}));
vi.mock('@/lib/paystack', () => ({
  initializePayment: paystack.initializePayment,
  verifyPayment: paystack.verifyPayment,
}));
vi.mock('@/lib/payments', () => ({ confirmOrderPayment: paymentConfirmation }));

import { POST } from '@/app/api/orders/[id]/pay/route';

const ORDER_ID = 'order-1';
const CUSTOMER_USER_ID = 'customer-user-1';

function unpaidOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: ORDER_ID,
    totalKobo: 150_000,
    paymentStatus: 'UNPAID',
    paystackReference: null,
    paystackCheckoutUrl: null,
    customerId: 'customer-1',
    customer: {
      userId: CUSTOMER_USER_ID,
      user: { email: 'customer@example.com' },
    },
    ...overrides,
  };
}

function payRequest(): NextRequest {
  return new NextRequest(`http://localhost:4028/api/orders/${ORDER_ID}/pay`, {
    method: 'POST',
  });
}

describe('POST /api/orders/[id]/pay (retry payment)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rateLimitLib.rateLimitRequest.mockResolvedValue(null);
    authLib.requireRole.mockResolvedValue({
      ok: true,
      session: { userId: CUSTOMER_USER_ID, role: 'CUSTOMER' },
    });
    db.order.update.mockResolvedValue({});
    db.order.updateMany.mockResolvedValue({ count: 1 });
    db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
    paystack.initializePayment.mockImplementation(
      async (_email, _amount, _metadata, _callback, reference) => ({
        status: true,
        data: { authorization_url: 'https://checkout.paystack.test/new', reference },
      })
    );
  });

  it('re-initializes payment for an unpaid order, stores the new reference, and returns the checkout URL', async () => {
    const order = unpaidOrder();
    db.order.findUnique.mockResolvedValue(order);
    paystack.initializePayment.mockImplementation(
      async (_email, _amount, _metadata, _callback, reference) => ({
        status: true,
        data: { authorization_url: 'https://checkout.paystack.test/authorize', reference },
      })
    );

    const response = await POST(payRequest(), {
      params: Promise.resolve({ id: ORDER_ID }),
    });

    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload).toMatchObject({
      paymentUrl: 'https://checkout.paystack.test/authorize',
      reference: expect.stringMatching(/^sparkle_/),
    });
    // Initialized at the stored server-side total, with the order-page
    // callback so the customer returns to a page that verifies the payment.
    expect(paystack.initializePayment).toHaveBeenCalledWith(
      'customer@example.com',
      150_000,
      expect.objectContaining({ orderId: ORDER_ID, customerId: 'customer-1' }),
      expect.stringContaining(`/customer/orders/${ORDER_ID}?payment=return`),
      expect.stringMatching(/^sparkle_/)
    );
    expect(db.order.updateMany).toHaveBeenCalledWith({
      where: { id: ORDER_ID, paystackReference: null, paymentStatus: 'UNPAID' },
      data: { paystackReference: expect.stringMatching(/^sparkle_/), paystackCheckoutUrl: null },
    });
  });

  it('rejects another customer’s order', async () => {
    db.order.findUnique.mockResolvedValue(unpaidOrder({ customer: { userId: 'someone-else' } }));

    const response = await POST(payRequest(), {
      params: Promise.resolve({ id: ORDER_ID }),
    });

    expect(response.status).toBe(403);
    expect(paystack.initializePayment).not.toHaveBeenCalled();
  });

  it('refuses to re-initialize an already paid order', async () => {
    db.order.findUnique.mockResolvedValue(unpaidOrder({ paymentStatus: 'PAID' }));

    const response = await POST(payRequest(), {
      params: Promise.resolve({ id: ORDER_ID }),
    });

    expect(response.status).toBe(409);
    expect(paystack.initializePayment).not.toHaveBeenCalled();
    expect(db.order.update).not.toHaveBeenCalled();
  });

  it('re-verifies an existing reference and never double-charges a completed checkout', async () => {
    // Order looks UNPAID locally, but its earlier transaction succeeded at
    // Paystack (e.g. the return-path verify call failed transiently).
    db.order.findUnique.mockResolvedValue(unpaidOrder({ paystackReference: 'existing-reference' }));
    paystack.verifyPayment.mockResolvedValue({
      status: true,
      data: {
        reference: 'existing-reference',
        amount: 150_000,
        currency: 'NGN',
        status: 'success',
      },
    });
    paymentConfirmation.mockResolvedValue({ ok: true, alreadyProcessed: false, order: {} });

    const response = await POST(payRequest(), {
      params: Promise.resolve({ id: ORDER_ID }),
    });

    expect(response.status).toBe(409);
    expect(paystack.verifyPayment).toHaveBeenCalledWith('existing-reference');
    // The locally-UNPAID order gets reconciled via the shared confirmation
    // logic (amount/currency validated), not billed again.
    expect(paymentConfirmation).toHaveBeenCalledWith(
      expect.objectContaining({ id: ORDER_ID }),
      expect.objectContaining({ reference: 'existing-reference', status: 'success' })
    );
    expect(paystack.initializePayment).not.toHaveBeenCalled();
    expect(db.order.update).not.toHaveBeenCalled();
  });

  it.each(['abandoned', 'failed', 'reversed'])(
    'starts a fresh checkout when the last attempt was %s',
    async (status) => {
      db.order.findUnique.mockResolvedValue(unpaidOrder({ paystackReference: 'old-reference' }));
      paystack.verifyPayment.mockResolvedValue({ status: true, data: { status } });

      const response = await POST(payRequest(), { params: Promise.resolve({ id: ORDER_ID }) });

      expect(response.status).toBe(200);
      expect((await response.json()).paymentUrl).toBe('https://checkout.paystack.test/new');
      // Only replaces the reference that was just checked, and remembers it.
      expect(db.order.updateMany.mock.calls[0][0].where).toMatchObject({
        paystackReference: 'old-reference',
        paymentStatus: 'UNPAID',
      });
      expect(db.auditLog.create.mock.calls[0][0].data.changes).toContain('old-reference');
    }
  );

  it('starts a fresh checkout when the last attempt never reached Paystack', async () => {
    db.order.findUnique.mockResolvedValue(unpaidOrder({ paystackReference: 'old-reference' }));
    paystack.verifyPayment.mockRejectedValue(
      Object.assign(new Error('Transaction reference not found'), { code: 'PAYSTACK_NOT_FOUND' })
    );
    const response = await POST(payRequest(), { params: Promise.resolve({ id: ORDER_ID }) });
    expect(response.status).toBe(200);
  });

  it.each(['processing', 'queued', 'pending', 'something-new'])(
    'never opens a second checkout while the last attempt is %s',
    async (status) => {
      db.order.findUnique.mockResolvedValue(unpaidOrder({ paystackReference: 'old-reference' }));
      paystack.verifyPayment.mockResolvedValue({ status: true, data: { status } });
      const response = await POST(payRequest(), { params: Promise.resolve({ id: ORDER_ID }) });
      expect(response.status).toBe(409);
      expect((await response.json()).code).toBe('PAYMENT_IN_PROGRESS');
      expect(paystack.initializePayment).not.toHaveBeenCalled();
    }
  );

  it('does not take payment for a cancelled order', async () => {
    db.order.findUnique.mockResolvedValue(unpaidOrder({ status: 'CANCELLED' }));
    const response = await POST(payRequest(), { params: Promise.resolve({ id: ORDER_ID }) });
    expect((await response.json()).code).toBe('CANCELLED');
    expect(paystack.initializePayment).not.toHaveBeenCalled();
  });

  it('returns the original checkout URL without creating a second transaction', async () => {
    db.order.findUnique.mockResolvedValue(
      unpaidOrder({
        paystackReference: 'existing-reference',
        paystackCheckoutUrl: 'https://checkout.paystack.test/previous',
      })
    );
    paystack.verifyPayment.mockResolvedValue({ status: true, data: { status: 'pending' } });
    const response = await POST(payRequest(), { params: Promise.resolve({ id: ORDER_ID }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      reference: 'existing-reference',
      paymentUrl: 'https://checkout.paystack.test/previous',
    });
    expect(paystack.initializePayment).not.toHaveBeenCalled();
  });

  it('does not replace a reference when verification fails', async () => {
    db.order.findUnique.mockResolvedValue(unpaidOrder({ paystackReference: 'existing-reference' }));
    paystack.verifyPayment.mockRejectedValue(new Error('provider unavailable'));
    const response = await POST(payRequest(), { params: Promise.resolve({ id: ORDER_ID }) });
    expect(response.status).toBe(503);
    expect(paystack.initializePayment).not.toHaveBeenCalled();
  });

  it('does not initialize when another request has claimed the order', async () => {
    db.order.findUnique.mockResolvedValue(unpaidOrder());
    db.order.updateMany.mockResolvedValue({ count: 0 });
    const response = await POST(payRequest(), { params: Promise.resolve({ id: ORDER_ID }) });
    expect(response.status).toBe(409);
    expect(paystack.initializePayment).not.toHaveBeenCalled();
  });

  it('reports a provider failure without leaking Paystack payloads', async () => {
    db.order.findUnique.mockResolvedValue(unpaidOrder());
    paystack.initializePayment.mockRejectedValue(
      new Error('Failed to initialize payment: Invalid key')
    );
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const response = await POST(payRequest(), {
      params: Promise.resolve({ id: ORDER_ID }),
    });

    expect(response.status).toBe(502);
    const payload = await response.json();
    expect(payload).toEqual({ error: 'Failed to initialize payment' });
    expect(db.order.update).not.toHaveBeenCalled();
  });

  it('404s an unknown order', async () => {
    db.order.findUnique.mockResolvedValue(null);

    const response = await POST(payRequest(), {
      params: Promise.resolve({ id: ORDER_ID }),
    });

    expect(response.status).toBe(404);
  });
});
