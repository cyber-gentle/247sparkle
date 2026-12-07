import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { transitionPaidOrder } from '@/lib/order-integrity';

const decisionSchema = z.object({
  action: z.enum(['APPROVE', 'DECLINE', 'MARK_REFUNDED']),
  note: z.string().trim().max(500).optional(),
  refundAmount: z.number().positive().optional(),
  refundReference: z.string().trim().max(100).optional(),
});

/**
 * PUT /api/admin/cancellations/[id] - decide a cancellation or refund request.
 *
 * APPROVE (CANCEL type): moves the order to CANCELLED when the state machine
 * allows it.
 * APPROVE (REFUND type): records the approval; the refund itself is sent from
 * the Paystack dashboard, then MARK_REFUNDED stores its reference — we never
 * claim money was returned before it was.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimitRequest(request, 'admin-mutation', RATE_LIMIT_POLICIES.mutation);
  if (limited) return limited;

  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const body = decisionSchema.parse(await request.json());

    const req_ = await prisma.cancellationRequest.findUnique({
      where: { id },
      include: { order: { select: { id: true, status: true, paymentStatus: true } } },
    });
    if (!req_) return NextResponse.json({ error: 'Request not found' }, { status: 404 });

    if (body.action === 'DECLINE') {
      if (req_.status !== 'PENDING') {
        return NextResponse.json({ error: 'Request is already resolved' }, { status: 409 });
      }
      const updated = await prisma.cancellationRequest.update({
        where: { id },
        data: {
          status: 'DECLINED',
          adminNote: body.note ?? null,
          resolvedBy: auth.session.userId,
          resolvedAt: new Date(),
        },
      });
      return NextResponse.json({ request: updated });
    }

    if (body.action === 'MARK_REFUNDED') {
      if (req_.type !== 'REFUND' || req_.status !== 'APPROVED') {
        return NextResponse.json(
          { error: 'Only an approved refund can be marked refunded' },
          { status: 409 }
        );
      }
      const updated = await prisma.cancellationRequest.update({
        where: { id },
        data: {
          status: 'COMPLETED',
          refundReference: body.refundReference ?? null,
          adminNote: body.note ?? req_.adminNote,
          resolvedBy: auth.session.userId,
          resolvedAt: new Date(),
        },
      });
      await prisma.auditLog.create({
        data: {
          action: 'REFUND_MARKED_COMPLETE',
          entityType: 'ORDER',
          entityId: req_.orderId,
          userId: auth.session.userId,
          changes: JSON.stringify({ requestId: id, reference: body.refundReference ?? null }),
        },
      });
      return NextResponse.json({ request: updated });
    }

    // APPROVE
    if (req_.status !== 'PENDING') {
      return NextResponse.json({ error: 'Request is already resolved' }, { status: 409 });
    }

    if (req_.type === 'CANCEL') {
      if (req_.order.status === 'CANCELLED') {
        return NextResponse.json({ error: 'Order is already cancelled' }, { status: 409 });
      }
      const transitioned = await transitionPaidOrder({
        orderId: req_.orderId,
        currentStatus: req_.order.status,
        nextStatus: 'CANCELLED',
        actorUserId: auth.session.userId,
      });
      if (!transitioned) {
        return NextResponse.json(
          { error: 'Order has moved too far to cancel — refund it instead' },
          { status: 409 }
        );
      }
    }

    const updated = await prisma.cancellationRequest.update({
      where: { id },
      data: {
        status: 'APPROVED',
        adminNote: body.note ?? null,
        refundAmount: body.refundAmount ?? (req_.type === 'REFUND' ? undefined : null),
        resolvedBy: auth.session.userId,
        resolvedAt: new Date(),
      },
    });

    await prisma.auditLog.create({
      data: {
        action: 'CANCELLATION_APPROVED',
        entityType: 'ORDER',
        entityId: req_.orderId,
        userId: auth.session.userId,
        changes: JSON.stringify({ requestId: id, type: req_.type }),
      },
    });

    return NextResponse.json({ request: updated });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    }
    console.error('Cancellation decision error:', error);
    return NextResponse.json({ error: 'Failed to update request' }, { status: 500 });
  }
}
