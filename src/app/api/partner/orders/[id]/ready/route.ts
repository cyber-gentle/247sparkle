import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { transitionPaidOrder } from '@/lib/order-integrity';
import { autoAssignReturnRider } from '@/lib/rider-routing';
import { isDropoffOrder } from '@/lib/dropoff';
import { notifyOrderStatusChange } from '@/lib/order-notifications';
import { logger } from '@/lib/logger';

/**
 * PUT /api/partner/orders/[id]/ready - "Mark Ready for Pickup".
 *
 * The partner signals cleaning is complete: the order moves IN_CLEANING →
 * OUT_FOR_DELIVERY via the shared atomic transition, so the rider can deliver
 * it back to the customer. Only the partner the order was routed to can do
 * this, and only while the order is in cleaning at their shop.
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
      select: { id: true, partnerId: true, status: true, serviceType: true, pickupOption: true },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (order.partnerId !== partner.id) {
      return NextResponse.json({ error: 'Forbidden - not your order' }, { status: 403 });
    }

    if (order.status !== 'IN_CLEANING') {
      return NextResponse.json(
        { error: 'Only orders currently in cleaning can be marked ready' },
        { status: 409 }
      );
    }

    // The shop finishing the work is the shop taking the order. An order can
    // reach cleaning before the shop tapped Accept (the rider hands the items
    // over first); stamping acceptance here keeps the 3-hour response sweep
    // from taking the order off the shop that has just cleaned it.
    await prisma.order.updateMany({
      where: { id, partnerId: partner.id, partnerAcceptedAt: null, partnerRejectedAt: null },
      data: { partnerAcceptedAt: new Date(), partnerResponseDueAt: null },
    });

    const updatedOrder = await transitionPaidOrder({
      orderId: id,
      currentStatus: 'IN_CLEANING',
      nextStatus: 'OUT_FOR_DELIVERY',
      actorUserId: userId,
    });

    if (!updatedOrder) {
      return NextResponse.json(
        { error: 'Order changed before it could be marked ready' },
        { status: 409 }
      );
    }

    // A drop-off customer collects from the shop: no rider is needed, so tell
    // them it is ready instead of looking for one.
    if (isDropoffOrder(order)) {
      void notifyOrderStatusChange(id, 'OUT_FOR_DELIVERY');
      return NextResponse.json(
        {
          message: 'Order marked ready for collection',
          order: { id: updatedOrder.id, status: updatedOrder.status },
          returnDelivery: 'CUSTOMER_COLLECTS',
        },
        { status: 200 }
      );
    }

    // The order now needs a rider to take it back. Pick one automatically; if
    // nobody is on duty the admins are told, and the sweep keeps retrying.
    // Best effort: the shop's action has already succeeded.
    const returnRider = await autoAssignReturnRider(id).catch((error) => {
      logger.error('return_rider_assignment_failed', {
        orderId: id,
        error: error instanceof Error ? error.message : 'unknown',
      });
      return { assigned: false as const };
    });

    return NextResponse.json(
      {
        message: 'Order marked ready for pickup',
        order: { id: updatedOrder.id, status: updatedOrder.status },
        returnDelivery: returnRider.assigned ? 'RIDER_ASSIGNED' : 'WAITING_FOR_RIDER',
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('Partner mark ready error:', error);
    return NextResponse.json({ error: 'Failed to mark order ready' }, { status: 500 });
  }
}
