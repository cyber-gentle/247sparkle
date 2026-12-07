import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';

const requestSchema = z.object({
  type: z.enum(['CANCEL', 'REFUND']),
  reason: z.string().trim().min(10, 'Please give a little more detail').max(500),
});

/**
 * POST /api/orders/[id]/cancellation - a customer asks to cancel or be refunded.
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
        cancellation: { select: { id: true } },
      },
    });
    if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    if (['COMPLETED', 'CANCELLED'].includes(order.status)) {
      return NextResponse.json(
        { error: 'Completed or cancelled orders cannot be changed here' },
        { status: 409 }
      );
    }
    if (order.cancellation) {
      return NextResponse.json(
        { error: 'You already have a pending request for this order' },
        { status: 409 }
      );
    }

    const created = await prisma.cancellationRequest.create({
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
        changes: JSON.stringify({ type: body.type, requestId: created.id }),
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
    console.error('Cancellation request error:', error);
    return NextResponse.json({ error: 'Failed to submit request' }, { status: 500 });
  }
}
