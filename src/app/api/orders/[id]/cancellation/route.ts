import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { customerRequestOption } from '@/lib/cancellations';

const requestSchema = z.object({
  type: z.enum(['CANCEL', 'REFUND']),
  reason: z.string().trim().min(10, 'Please give a little more detail').max(500),
});

/**
 * POST /api/orders/[id]/cancellation - a customer asks to cancel, to be
 * refunded, or reports a problem with a finished order (a REFUND request).
 *
 * This never changes the order by itself: an admin decides. One request per
 * order, so a customer cannot stack competing requests.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimitRequest(
    request,
    'cancellation-request',
    RATE_LIMIT_POLICIES.mutation
  );
  if (limited) return limited;

  const auth = await requireRole(request, ['CUSTOMER']);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const body = requestSchema.parse(await request.json());

    const customer = await prisma.customer.findUnique({
      where: { userId: auth.session.userId },
      select: { id: true },
    });
    if (!customer) return NextResponse.json({ error: 'Customer not found' }, { status: 404 });

    const order = await prisma.order.findFirst({
      where: { id, customerId: customer.id },
      select: {
        id: true,
        status: true,
        paymentStatus: true,
        updatedAt: true,
        cancellation: { select: { id: true, status: true, createdAt: true } },
      },
    });
    if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

    const allowed = customerRequestOption(order);
    if (!allowed) {
      return NextResponse.json(
        {
          error: order.cancellation
            ? 'You already have a request for this order'
            : ['COMPLETED', 'CANCELLED'].includes(order.status)
              ? 'This order cannot be changed here'
              : 'Work on this order has started, so it can no longer be cancelled or refunded',
        },
        { status: 409 }
      );
    }
    if (allowed === 'REPORT_PROBLEM' && body.type !== 'REFUND') {
      return NextResponse.json(
        { error: 'This order is finished, so it can no longer be cancelled' },
        { status: 409 }
      );
    }
    if (body.type === 'REFUND' && order.paymentStatus !== 'PAID') {
      return NextResponse.json(
        { error: 'This order has not been paid for. You can cancel it instead.' },
        { status: 409 }
      );
    }

    const created = order.cancellation
      ? // A second request replaces the declined one, which stays in the audit log.
        await prisma.cancellationRequest.update({
          where: { id: order.cancellation.id, status: 'DECLINED' },
          data: {
            type: body.type,
            reason: body.reason,
            status: 'PENDING',
            createdAt: new Date(),
            adminNote: null,
            refundAmount: null,
            refundReference: null,
            resolvedBy: null,
            resolvedAt: null,
          },
        })
      : await prisma.cancellationRequest.create({
          data: {
            orderId: order.id,
            customerId: customer.id,
            type: body.type,
            reason: body.reason,
          },
        });

    await prisma.auditLog.create({
      data: {
        action: 'CANCELLATION_REQUESTED',
        entityType: 'ORDER',
        entityId: order.id,
        userId: auth.session.userId,
        changes: JSON.stringify({ type: body.type, reason: body.reason, requestId: created.id }),
      },
    });

    return NextResponse.json({ request: created }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0]?.message ?? 'Invalid request' },
        { status: 400 }
      );
    }
    // Sent twice at once: the other one got there first.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      ['P2002', 'P2025'].includes(error.code)
    ) {
      return NextResponse.json(
        { error: 'You already have a request for this order' },
        { status: 409 }
      );
    }
    console.error('Cancellation request error:', error);
    return NextResponse.json({ error: 'Failed to submit request' }, { status: 500 });
  }
}
