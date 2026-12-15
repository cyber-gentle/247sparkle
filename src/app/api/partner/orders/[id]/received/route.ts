import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { transitionPaidOrder } from '@/lib/order-integrity';
import { notifyOrderStatusChange } from '@/lib/order-notifications';
import { isDropoffOrder } from '@/lib/dropoff';

/**
 * PUT /api/partner/orders/[id]/received - the shop has the customer's items.
 *
 * Drop-off orders only. The customer brought the items in, so there is no
 * rider handing them over: the shop saying it has them is what starts the
 * cleaning (PAID_UNASSIGNED -> IN_CLEANING). The shop must have accepted the
 * order first, which is also when the customer was told where to go.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimitRequest(request, 'partner-mutation', RATE_LIMIT_POLICIES.mutation);
  if (limited) return limited;

  const auth = await requireRole(request, ['PARTNER']);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const userId = auth.session.userId;

    const partner = await prisma.partner.findUnique({ where: { userId } });
    if (!partner) {
      return NextResponse.json({ error: 'Partner not found' }, { status: 404 });
    }

    const order = await prisma.order.findUnique({
      where: { id },
      select: {
        id: true,
        partnerId: true,
        status: true,
        serviceType: true,
        pickupOption: true,
        partnerAcceptedAt: true,
      },
    });
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }
    if (order.partnerId !== partner.id) {
      return NextResponse.json({ error: 'Forbidden - not your order' }, { status: 403 });
    }
    if (!isDropoffOrder(order)) {
      return NextResponse.json(
        { error: 'Only drop-off orders are received at the shop' },
        { status: 409 }
      );
    }
    if (order.status !== 'PAID_UNASSIGNED') {
      return NextResponse.json(
        { error: 'This order is not waiting for the customer to drop off' },
        { status: 409 }
      );
    }
    if (!order.partnerAcceptedAt) {
      return NextResponse.json(
        { error: 'Accept the order first, so the customer knows to bring the items here' },
        { status: 409 }
      );
    }

    const updatedOrder = await transitionPaidOrder({
      orderId: id,
      currentStatus: 'PAID_UNASSIGNED',
      nextStatus: 'IN_CLEANING',
      actorUserId: userId,
    });
    if (!updatedOrder) {
      return NextResponse.json(
        { error: 'Order changed before it could be marked received' },
        { status: 409 }
      );
    }

    void notifyOrderStatusChange(id, 'IN_CLEANING');

    return NextResponse.json(
      {
        message: 'Items marked as received',
        order: { id: updatedOrder.id, status: updatedOrder.status },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('Partner mark received error:', error);
    return NextResponse.json({ error: 'Failed to mark order received' }, { status: 500 });
  }
}
