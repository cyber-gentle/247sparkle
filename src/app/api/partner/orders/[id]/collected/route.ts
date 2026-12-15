import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { transitionPaidOrder } from '@/lib/order-integrity';
import { notifyOrderStatusChange } from '@/lib/order-notifications';
import { isDropoffOrder } from '@/lib/dropoff';

/**
 * PUT /api/partner/orders/[id]/collected - the customer has taken their items.
 *
 * Drop-off orders only. This completes the order (OUT_FOR_DELIVERY ->
 * COMPLETED), and the shop's earning is recorded as part of that transition,
 * exactly as it is when a rider completes a delivery. No rider is paid because
 * none ran a leg.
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
    if (!isDropoffOrder(order)) {
      return NextResponse.json(
        { error: 'Only drop-off orders are collected at the shop' },
        { status: 409 }
      );
    }
    if (order.status !== 'OUT_FOR_DELIVERY') {
      return NextResponse.json(
        { error: 'Only orders marked ready for collection can be handed over' },
        { status: 409 }
      );
    }

    const updatedOrder = await transitionPaidOrder({
      orderId: id,
      currentStatus: 'OUT_FOR_DELIVERY',
      nextStatus: 'COMPLETED',
      actorUserId: userId,
    });
    if (!updatedOrder) {
      return NextResponse.json(
        { error: 'Order changed before it could be completed' },
        { status: 409 }
      );
    }

    void notifyOrderStatusChange(id, 'COMPLETED');

    return NextResponse.json(
      {
        message: 'Order completed. Your earning has been recorded.',
        order: { id: updatedOrder.id, status: updatedOrder.status },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('Partner mark collected error:', error);
    return NextResponse.json({ error: 'Failed to complete order' }, { status: 500 });
  }
}
