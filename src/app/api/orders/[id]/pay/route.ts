import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { initializePayment, verifyPayment } from '@/lib/paystack';
import { confirmOrderPayment } from '@/lib/payments';
import { claimPaymentReference } from '@/lib/payment-attempts';
import { isPaystackNotFound } from '@/lib/paystack-errors';
import { paymentCallbackUrl } from '@/lib/payment-callback';

// Attempts that ended without payment. Only these may be replaced by a new one.
const ENDED_UNPAID = ['abandoned', 'failed', 'reversed'];

// Paystack calls a checkout "abandoned" from the moment it opens until it is
// paid. An attempt this new is therefore a second click, not a retry.
const JUST_STARTED_MS = 30_000;

/**
 * POST /api/orders/[id]/pay — start, resume or retry payment for an order.
 *
 * Paystack is asked about any earlier attempt first. A paid one is reconciled,
 * a live one is resumed, and one that ended unpaid (or never reached Paystack)
 * is replaced with a fresh reference. Every 409 carries a `code`, because
 * "already paid" and "not payable right now" must never look the same.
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
      return NextResponse.json(
        { error: 'Order is already paid', code: 'ALREADY_PAID' },
        { status: 409 }
      );
    }

    if (order.status === 'CANCELLED') {
      return NextResponse.json(
        { error: 'This order was cancelled and can no longer be paid for.', code: 'CANCELLED' },
        { status: 409 }
      );
    }

    if (!order.totalKobo || order.totalKobo <= 0) {
      return NextResponse.json({ error: 'Order has no payable amount' }, { status: 400 });
    }

    // Guard against double-charging: if a previous transaction exists, ask
    // Paystack about it first. An order can look UNPAID locally while its
    // checkout actually completed (e.g. the verify call failed transiently on
    // the way back) — re-initializing then would bill the customer twice.
    if (order.paystackReference) {
      const justStarted =
        !!order.updatedAt && Date.now() - order.updatedAt.getTime() < JUST_STARTED_MS;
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
              {
                error: 'Your payment needs manual review. Please contact support.',
                code: 'PAYMENT_REVIEW',
              },
              { status: 409 }
            );
          }
          return NextResponse.json(
            { error: 'Order is already paid', code: 'ALREADY_PAID' },
            { status: 409 }
          );
        }
        const { status } = previous.data;
        const opening = justStarted && status === 'abandoned';
        if (opening || !ENDED_UNPAID.includes(status)) {
          // Still live: reuse it rather than creating a second payable checkout.
          if ((opening || ['pending', 'ongoing'].includes(status)) && order.paystackCheckoutUrl) {
            return NextResponse.json({
              message: 'Resume your existing checkout',
              paymentUrl: order.paystackCheckoutUrl,
              reference: order.paystackReference,
            });
          }
          return NextResponse.json(
            {
              error: 'Your last payment is still being processed. Please check again shortly.',
              code: 'PAYMENT_IN_PROGRESS',
            },
            { status: 409 }
          );
        }
      } catch (error) {
        // No record at Paystack means checkout never started, so a retry is
        // safe. Any other failure is unknown, and unknown must not charge twice.
        if (!isPaystackNotFound(error)) {
          return NextResponse.json(
            { error: 'Unable to verify the existing payment. Please try again later.' },
            { status: 503 }
          );
        }
        if (justStarted) {
          return NextResponse.json(
            {
              error: 'Your payment is still being set up. Please try again in a moment.',
              code: 'PAYMENT_IN_PROGRESS',
            },
            { status: 409 }
          );
        }
      }
    }

    const paymentReference = await claimPaymentReference({
      orderId: order.id,
      previousReference: order.paystackReference,
      actorUserId: userId,
    });
    if (!paymentReference) {
      return NextResponse.json(
        {
          error: 'Another payment attempt is already in progress.',
          code: 'PAYMENT_IN_PROGRESS',
        },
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
    await prisma.order.updateMany({
      where: { id: order.id, paystackReference: paymentReference },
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
