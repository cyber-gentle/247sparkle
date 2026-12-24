import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { cancelUnpaidOrder, transitionPaidOrder } from '@/lib/order-integrity';
import { NOT_STARTED_STATUSES } from '@/lib/cancellations';
import { PayoutError, withholdPartnerPayout } from '@/lib/partner-payouts';

const decisionSchema = z.object({
  action: z.enum(['APPROVE', 'DECLINE', 'MARK_REFUNDED']),
  note: z.string().trim().max(500).optional(),
  refundAmount: z.number().positive().optional(),
  refundReference: z.string().trim().max(100).optional(),
  // MARK_REFUNDED on a finished order: whether the shop is still paid for it.
  payShop: z.boolean().optional(),
});

const conflict = (error: string) => NextResponse.json({ error }, { status: 409 });

/**
 * PUT /api/admin/cancellations/[id] - decide a cancellation or refund request.
 *
 * APPROVE moves the order to CANCELLED: always for a cancellation, and for a
 * refund when the work has not started. A refund approved later leaves the order
 * moving, so the customer still gets their items back.
 *
 * If the order was paid, the request then waits as APPROVED. The refund itself
 * is sent from the Paystack dashboard, and MARK_REFUNDED records it: we never
 * claim money was returned before it was. The shop's payout is held throughout.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimitRequest(request, 'admin-mutation', RATE_LIMIT_POLICIES.mutation);
  if (limited) return limited;

  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const body = decisionSchema.parse(await request.json());
    const actorUserId = auth.session.userId;

    const req_ = await prisma.cancellationRequest.findUnique({
      where: { id },
      include: {
        order: { select: { id: true, status: true, paymentStatus: true, totalAmount: true } },
      },
    });
    if (!req_) return NextResponse.json({ error: 'Request not found' }, { status: 404 });
    const { order } = req_;

    if (body.action === 'DECLINE') {
      if (req_.status !== 'PENDING') return conflict('Request is already resolved');
      const updated = await prisma.cancellationRequest.update({
        where: { id },
        data: {
          status: 'DECLINED',
          adminNote: body.note ?? null,
          resolvedBy: actorUserId,
          resolvedAt: new Date(),
        },
      });
      return NextResponse.json({ request: updated });
    }

    if (body.action === 'MARK_REFUNDED') {
      if (req_.status !== 'APPROVED' || order.paymentStatus !== 'PAID') {
        return conflict('Only an approved request on a paid order can be marked refunded');
      }
      const refundAmount = body.refundAmount ?? req_.refundAmount ?? order.totalAmount;
      if (refundAmount > order.totalAmount) {
        return NextResponse.json(
          { error: 'The refund cannot be more than the customer paid' },
          { status: 400 }
        );
      }
      if (order.status !== 'COMPLETED' && order.status !== 'CANCELLED') {
        return conflict(
          'This order is still in progress. Finish it first, so the shop’s pay can be settled.'
        );
      }

      // Before the request closes, which would release the hold on the payout.
      if (order.status === 'COMPLETED' && body.payShop === false) {
        await withholdPartnerPayout(order.id, actorUserId);
      }

      const updated = await prisma.cancellationRequest.update({
        where: { id },
        data: {
          status: 'COMPLETED',
          refundAmount,
          refundReference: body.refundReference ?? null,
          adminNote: body.note ?? req_.adminNote,
          resolvedBy: actorUserId,
          resolvedAt: new Date(),
        },
      });
      await prisma.auditLog.create({
        data: {
          action: 'REFUND_MARKED_COMPLETE',
          entityType: 'ORDER',
          entityId: order.id,
          userId: actorUserId,
          changes: JSON.stringify({
            requestId: id,
            refundAmount,
            reference: body.refundReference ?? null,
            payShop: body.payShop ?? true,
          }),
        },
      });
      return NextResponse.json({ request: updated });
    }

    // APPROVE
    if (req_.status !== 'PENDING') return conflict('Request is already resolved');

    const paid = order.paymentStatus === 'PAID';
    if (order.status === 'COMPLETED' && req_.type === 'CANCEL') {
      return conflict(
        'This order is already finished. Decline this request; the customer can then report a problem.'
      );
    }
    if (!paid && req_.type === 'REFUND') {
      return conflict('This order was never paid for, so there is nothing to refund. Decline it.');
    }

    const stop =
      order.status !== 'CANCELLED' &&
      (req_.type === 'CANCEL' || NOT_STARTED_STATUSES.includes(order.status));
    if (stop) {
      const cancelled = paid
        ? await transitionPaidOrder({
            orderId: order.id,
            currentStatus: order.status,
            nextStatus: 'CANCELLED',
            actorUserId,
          })
        : await cancelUnpaidOrder(order.id, actorUserId);
      if (!cancelled) return conflict('The order has just changed. Refresh and try again.');
    }

    const updated = await prisma.cancellationRequest.update({
      where: { id },
      data: {
        // With nothing paid there is nothing to refund, so this is the end of it.
        status: paid ? 'APPROVED' : 'COMPLETED',
        adminNote: body.note ?? null,
        refundAmount: paid ? (body.refundAmount ?? undefined) : null,
        resolvedBy: actorUserId,
        resolvedAt: new Date(),
      },
    });

    await prisma.auditLog.create({
      data: {
        action: 'CANCELLATION_APPROVED',
        entityType: 'ORDER',
        entityId: order.id,
        userId: actorUserId,
        changes: JSON.stringify({ requestId: id, type: req_.type, orderStopped: stop }),
      },
    });

    return NextResponse.json({ request: updated });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    }
    if (error instanceof PayoutError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Cancellation decision error:', error);
    return NextResponse.json({ error: 'Failed to update request' }, { status: 500 });
  }
}
