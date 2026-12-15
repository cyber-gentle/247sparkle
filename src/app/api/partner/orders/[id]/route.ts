import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { PARTNER_REVENUE_SHARE } from '@/lib/commission-rates';
import { isDropoffOrder } from '@/lib/dropoff';

/**
 * GET /api/partner/orders/[id] - Full detail for one of this partner's orders.
 *
 * Scoped to the signed-in partner: another partner's order id returns 404 so
 * the endpoint cannot be used to probe which orders exist.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, ['PARTNER']);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;

    const partner = await prisma.partner.findUnique({
      where: { userId: auth.session.userId },
      select: { id: true },
    });
    if (!partner) {
      return NextResponse.json({ error: 'Partner not found' }, { status: 404 });
    }

    const order = await prisma.order.findFirst({
      where: { id, partnerId: partner.id },
      include: {
        customer: {
          include: { user: { select: { fullName: true, phone: true } } },
        },
        items: true,
        rider: {
          include: { user: { select: { fullName: true, phone: true } } },
        },
      },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    return NextResponse.json(
      {
        order: {
          id: order.id,
          status: order.status,
          serviceType: order.serviceType,
          partnerPayout: Math.round(order.totalAmount * PARTNER_REVENUE_SHARE),
          createdAt: order.createdAt,
          completedAt: order.status === 'COMPLETED' ? order.updatedAt : null,
          canMarkReady: order.status === 'IN_CLEANING',
          isDropoff: isDropoffOrder(order),
          canMarkReceived:
            isDropoffOrder(order) &&
            order.status === 'PAID_UNASSIGNED' &&
            !!order.partnerAcceptedAt,
          canHandOver: isDropoffOrder(order) && order.status === 'OUT_FOR_DELIVERY',
          partnerAcceptedAt: order.partnerAcceptedAt,
          scheduledDate: order.scheduledDate,
          scheduledTime: order.scheduledTime,
          pickupOption: order.pickupOption,
          pickupAddress: order.pickupAddress,
          deliveryAddress: order.deliveryAddress,
          customer: {
            name: order.customer?.user.fullName ?? 'Unknown',
            phone: order.customer?.user.phone ?? '',
          },
          rider: order.rider
            ? { name: order.rider.user.fullName, phone: order.rider.user.phone }
            : null,
          items: order.items.map((item) => ({
            id: item.id,
            itemName: item.itemName,
            quantity: item.quantity,
            isWhiteGroup: item.isWhiteGroup,
          })),
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Get partner order detail error:', error);
    return NextResponse.json({ error: 'Failed to fetch order' }, { status: 500 });
  }
}
