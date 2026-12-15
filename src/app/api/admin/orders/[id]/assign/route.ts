import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { assignRiderToPaidOrder } from '@/lib/order-integrity';
import { isDropoffOrder } from '@/lib/dropoff';

const assignRiderSchema = z.object({
  riderId: z.string().min(1, 'riderId is required'),
});

/**
 * PUT /api/admin/orders/[id]/assign - Manually assign a rider to a paid,
 * unassigned order (admin only).
 *
 * The atomic claim inside assignRiderToPaidOrder guards against races and
 * double-assignment (riderId must still be null and the order must still be
 * PAID / PAID_UNASSIGNED), so a concurrent rider self-accept or a replayed
 * admin request simply returns 409.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimitRequest(request, 'admin-mutation', RATE_LIMIT_POLICIES.mutation);
  if (limited) return limited;

  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const body = await request.json();
    const { riderId } = assignRiderSchema.parse(body);

    const rider = await prisma.rider.findUnique({
      where: { id: riderId },
    });

    if (!rider) {
      return NextResponse.json({ error: 'Rider not found' }, { status: 404 });
    }

    if (rider.approvalStatus !== 'APPROVED') {
      return NextResponse.json(
        { error: 'Only approved riders can be assigned to orders' },
        { status: 400 }
      );
    }

    if (rider.availabilityStatus === 'OFF_DUTY') {
      return NextResponse.json(
        { error: 'Selected rider is currently off duty and cannot be assigned' },
        { status: 400 }
      );
    }

    const order = await prisma.order.findUnique({
      where: { id },
      select: {
        id: true,
        paymentStatus: true,
        status: true,
        riderId: true,
        serviceType: true,
        pickupOption: true,
      },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (
      isDropoffOrder(order) &&
      (order.status === 'PAID_UNASSIGNED' || order.status === 'OUT_FOR_DELIVERY')
    ) {
      return NextResponse.json(
        {
          error:
            'This is a drop-off order: the customer brings the items to the shop and collects them, so no rider is needed',
        },
        { status: 409 }
      );
    }

    // Pre-check for clearer errors; the transaction re-guards atomically.
    const isAssignable =
      order.paymentStatus === 'PAID' &&
      ((order.status === 'PAID_UNASSIGNED' && !order.riderId) ||
        order.status === 'OUT_FOR_DELIVERY');

    if (!isAssignable) {
      return NextResponse.json(
        {
          error:
            order.status === 'PAID_UNASSIGNED' && order.riderId
              ? 'This order already has a rider assigned'
              : 'Only paid unassigned orders or orders ready for delivery can be assigned a rider',
        },
        { status: 409 }
      );
    }

    const updatedOrder = await assignRiderToPaidOrder({
      orderId: id,
      riderId,
      actorUserId: auth.session.userId,
    });

    if (!updatedOrder) {
      return NextResponse.json(
        { error: 'Order is no longer available for assignment' },
        { status: 409 }
      );
    }

    // The rider has been offered the job, not given it. The customer is told
    // when the rider accepts, and the order moves only from then.

    return NextResponse.json(
      {
        message: 'Job offered to the rider. The order moves once they accept.',
        order: {
          id: updatedOrder.id,
          status: updatedOrder.status,
          rider: updatedOrder.rider?.user
            ? {
                id: updatedOrder.rider.id,
                fullName: updatedOrder.rider.user.fullName,
                phone: updatedOrder.rider.user.phone,
              }
            : null,
        },
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('Admin assign rider error:', error);

    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Validation failed', details: error.issues },
        { status: 400 }
      );
    }

    return NextResponse.json({ error: 'Failed to assign rider' }, { status: 500 });
  }
}
