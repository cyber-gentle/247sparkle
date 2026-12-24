import { beforeEach, describe, expect, it, vi } from 'vitest';

const paystackHttp = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
}));

vi.mock('axios', () => ({
  default: {
    create: vi.fn(() => paystackHttp),
  },
}));

import {
  getNigerianBanks,
  initializePayment,
  verifyPayment,
  verifyTransfer,
} from '../../src/lib/paystack';
import { isPaystackNotFound } from '../../src/lib/paystack-errors';

describe('Paystack client boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('tells "no such reference" apart from every other failure', async () => {
    const fail = (error: object) => {
      paystackHttp.get.mockRejectedValueOnce(Object.assign(new Error('request failed'), error));
      return verifyTransfer('ref').catch((e) => isPaystackNotFound(e));
    };
    const reply = (status: number, message: string) => ({
      response: { status, data: { message } },
    });

    expect(await fail(reply(404, 'Transfer not found'))).toBe(true);
    expect(await fail(reply(400, 'Transaction reference not found.'))).toBe(true);
    // Treating any of these as "never sent" could pay someone twice.
    expect(await fail({})).toBe(false); // timeout
    expect(await fail({ response: { status: 404, data: '<html>' } })).toBe(false);
    expect(await fail(reply(401, 'Invalid key'))).toBe(false);
    expect(await fail(reply(500, 'Resource not found'))).toBe(false);
  });

  it('queries Paystack using its Nigeria country filter', async () => {
    const banks = [{ id: 1, name: 'Access Bank', code: '044' }];
    paystackHttp.get.mockResolvedValue({ data: { status: true, data: banks } });

    await expect(getNigerianBanks()).resolves.toEqual(banks);
    expect(paystackHttp.get).toHaveBeenCalledWith('/bank?country=nigeria');
  });

  it('rejects a non-positive or non-integer payment amount before any Paystack call', async () => {
    await expect(initializePayment('customer@example.com', 0)).rejects.toThrow(
      'Payment amount must be a positive integer kobo value'
    );
    await expect(initializePayment('customer@example.com', 1250.5)).rejects.toThrow(
      'Payment amount must be a positive integer kobo value'
    );

    expect(paystackHttp.post).not.toHaveBeenCalled();
  });

  it('initializes a transaction with server-calculated kobo and order metadata', async () => {
    const response = {
      status: true,
      message: 'Authorization URL created',
      data: {
        authorization_url: 'https://checkout.paystack.test/authorize',
        access_code: 'access-code',
        reference: 'reference-123',
      },
    };
    paystackHttp.post.mockResolvedValue({ data: response });

    await expect(
      initializePayment('customer@example.com', 125075, { orderId: 'order-1' })
    ).resolves.toEqual(response);

    expect(paystackHttp.post).toHaveBeenCalledWith('/transaction/initialize', {
      email: 'customer@example.com',
      amount: 125075,
      metadata: { orderId: 'order-1' },
    });
  });

  it('sends callback_url when given so checkout returns the customer to the app', async () => {
    paystackHttp.post.mockResolvedValue({
      data: {
        status: true,
        message: 'ok',
        data: { authorization_url: 'u', access_code: 'a', reference: 'r' },
      },
    });

    await initializePayment(
      'customer@example.com',
      125075,
      { orderId: 'order-1' },
      'http://localhost:4028/customer/orders/order-1?payment=return'
    );

    expect(paystackHttp.post).toHaveBeenCalledWith('/transaction/initialize', {
      email: 'customer@example.com',
      amount: 125075,
      metadata: { orderId: 'order-1' },
      callback_url: 'http://localhost:4028/customer/orders/order-1?payment=return',
    });
  });

  it('verifies by reference and reports a provider error without exposing provider payloads', async () => {
    paystackHttp.get.mockRejectedValue({
      response: { data: { message: 'Transaction not found' } },
      message: 'Request failed',
    });

    await expect(verifyPayment('missing-reference')).rejects.toThrow(
      'Failed to verify payment: Transaction not found'
    );
    expect(paystackHttp.get).toHaveBeenCalledWith('/transaction/verify/missing-reference');
  });
});
