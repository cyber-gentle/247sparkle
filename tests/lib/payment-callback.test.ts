import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { paymentCallbackUrl } from '@/lib/payment-callback';

afterEach(() => vi.unstubAllEnvs());

describe('payment callback URL', () => {
  it('uses the configured site instead of client-provided forwarded headers', () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://shop.example');
    const request = new NextRequest('http://internal.example/api/orders', {
      headers: { 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'https' },
    });
    expect(paymentCallbackUrl(request, 'order-1')).toBe(
      'https://shop.example/customer/orders/order-1?payment=return'
    );
  });

  it('rejects a missing site URL in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    expect(() => paymentCallbackUrl(new NextRequest('http://localhost/'), 'order-1')).toThrow();
  });
});
