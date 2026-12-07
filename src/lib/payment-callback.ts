import type { NextRequest } from 'next/server';

export function paymentCallbackUrl(request: NextRequest, orderId: string): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!configured && process.env.NODE_ENV === 'production') {
    throw new Error('NEXT_PUBLIC_SITE_URL must be configured for payments');
  }
  const base = new URL(configured || request.nextUrl.origin);
  if (
    base.protocol !== 'https:' &&
    !(process.env.NODE_ENV !== 'production' && base.protocol === 'http:')
  ) {
    throw new Error('Invalid payment callback URL');
  }
  return new URL(`/customer/orders/${encodeURIComponent(orderId)}?payment=return`, base).toString();
}
