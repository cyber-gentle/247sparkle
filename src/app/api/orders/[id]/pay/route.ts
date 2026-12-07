import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { initializePayment, verifyPayment } from '@/lib/paystack';
import { confirmOrderPayment } from '@/lib/payments';
import { randomUUID } from 'node:crypto';
import { paymentCallbackUrl } from '@/lib/payment-callback';

/**
 * POST /api/orders/[id]/pay — (re-)initialize Paystack payment for an order.
 *
 * For legacy orders with no reference, atomically reserve one before asking
 * Paystack to initialize checkout. Existing references are never replaced;
 * when available, their original checkout URL can be resumed safely.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimitRequest(request, 'order-mutation', RATE_LIMIT_POLICIES.mutation);
  if (limited) return limited;

  const auth = await requireRole(request, ['CUSTOMER']);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const userId = auth.session.userId;

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        customer: {
          include: {
            user: {
              select: { email: true },
            },
          },
        },
      },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (order.customer.userId !== userId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (order.paymentStatus === 'PAID') {
      return NextResponse.json({ error: 'Order is already paid' }, { status: 409 });
    }

    if (!order.totalKobo || order.totalKobo <= 0) {
      return NextResponse.json({ error: 'Order has no payable amount' }, { status: 400 });
    }

    // Guard against double-charging: if a previous transaction exists, ask
    // Paystack about it first. An order can look UNPAID locally while its
    // checkout actually completed (e.g. the verify call failed transiently on
    // the way back) — re-initializing then would bill the customer twice.
    if (order.paystackReference) {
      try {
        const previous = await verifyPayment(order.paystackReference);
        if (previous.status && previous.data.status === 'success') {
          const confirmed = await confirmOrderPayment(order, {
            reference: order.paystackReference,
            amount: previous.data.amount,
            currency: previous.data.currency,
            status: previous.data.status,
          });
          if (!confirmed.ok) {
            return NextResponse.json(
              { error: 'Payment needs manual review. Contact support.' },
              { status: 409 }
            );
          }
          return NextResponse.json({ error: 'Order is already paid' }, { status: 409 });
        }
        // Reuse the same pending transaction rather than creating a second
        // payable checkout. Paystack may expire the URL; abandoned, failed,
        // or legacy attempts without a URL still require support review.
        if (
          previous.status &&
          ['pending', 'ongoing'].includes(previous.data.status) &&
          order.paystackCheckoutUrl
        ) {
          return NextResponse.json({
            message: 'Resume your existing checkout',
            paymentUrl: order.paystackCheckoutUrl,
            reference: order.paystackReference,
          });
        }
        return NextResponse.json(
          { error: 'An existing payment requires review. Contact support before retrying.' },
          { status: 409 }
        );
      } catch {
        return NextResponse.json(
          { error: 'Unable to verify the existing payment. Please try again later.' },
          { status: 503 }
        );
      }
    }

    const paymentReference = `sparkle_${randomUUID().replace(/-/g, '')}`;
    const claimed = await prisma.order.updateMany({
      where: { id: order.id, paystackReference: null, paymentStatus: 'UNPAID' },
      data: { paystackReference: paymentReference },
    });
    if (claimed.count !== 1) {
      return NextResponse.json(
        { error: 'Another payment attempt is already in progress.' },
        { status: 409 }
      );
    }

    const callbackUrl = paymentCallbackUrl(request, order.id);
    const paystackResponse = await initializePayment(
      order.customer.user.email,
      order.totalKobo,
      {
        orderId: order.id,
        customerId: order.customerId,
      },
      callbackUrl,
      paymentReference
    );
    if (!paystackResponse.status || paystackResponse.data.reference !== paymentReference) {
      throw new Error('Paystack returned an unexpected payment reference');
    }
    await prisma.order.update({
      where: { id: order.id },
      data: { paystackCheckoutUrl: paystackResponse.data.authorization_url },
    });

    return NextResponse.json(
      {
        message: 'Payment initialized successfully',
        paymentUrl: paystackResponse.data.authorization_url,
        reference: paystackResponse.data.reference,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('Retry payment error:', error);
    return NextResponse.json({ error: 'Failed to initialize payment' }, { status: 502 });
  }
}
