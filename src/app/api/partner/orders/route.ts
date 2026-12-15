import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { PARTNER_REVENUE_SHARE } from '@/lib/commission-rates';
import { isDropoffOrder } from '@/lib/dropoff';

/**
 * GET /api/partner/orders - Orders routed to this partner for cleaning.
 *
 * Active orders first (newest first), then completed/cancelled history.
 */
export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['PARTNER']);
  if (!auth.ok) return auth.response;

  try {
    const userId = auth.session.userId;

    const partner = await prisma.partner.findUnique({ where: { userId } });
    if (!partner) {
      return NextResponse.json({ error: 'Partner not found' }, { status: 404 });
    }

    const orders = await prisma.order.findMany({
      where: { partnerId: partner.id },
      include: {
        customer: {
          include: { user: { select: { fullName: true, phone: true } } },
        },
        items: true,
        rider: {
          include: { user: { select: { fullName: true, phone: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const ACTIVE_STATUSES = ['PICKED_UP', 'IN_CLEANING'];
    // A drop-off order is the shop's to act on at two more points: while it
    // waits for the customer to bring the items, and once it is ready and
    // waiting to be collected. For any other order those are rider legs.
    const isActive = (o: (typeof orders)[number]) =>
      ACTIVE_STATUSES.includes(o.status) ||
      (isDropoffOrder(o) && (o.status === 'PAID_UNASSIGNED' || o.status === 'OUT_FOR_DELIVERY'));
    const active = orders
      .filter(isActive)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const history = orders.filter((o) => !isActive(o));

    const toDTO = (o: (typeof orders)[number]) => ({
      id: o.id,
      status: o.status,
      serviceType: o.serviceType,
      paymentStatus: o.paymentStatus,
      partnerPayout: Math.round(o.totalAmount * PARTNER_REVENUE_SHARE),
      createdAt: o.createdAt,
      // "Ready for pickup" is actionable while the items are still being
      // cleaned at the shop.
      canMarkReady: o.status === 'IN_CLEANING',
      isDropoff: isDropoffOrder(o),
      // Drop-off steps. Receiving needs the shop to have said yes first, since
      // that is when the customer learns where to bring the items.
      canMarkReceived: isDropoffOrder(o) && o.status === 'PAID_UNASSIGNED' && !!o.partnerAcceptedAt,
      canHandOver: isDropoffOrder(o) && o.status === 'OUT_FOR_DELIVERY',
      partnerAcceptedAt: o.partnerAcceptedAt,
      customer: {
        name: o.customer?.user.fullName ?? 'Unknown',
        phone: o.customer?.user.phone ?? '',
      },
      rider: o.rider ? { name: o.rider.user.fullName, phone: o.rider.user.phone } : null,
      itemCount: o.items.length,
      items: o.items.map((item) => ({
        itemName: item.itemName,
        quantity: item.quantity,
      })),
    });

    return NextResponse.json({
      activeOrders: active.map(toDTO),
      orderHistory: history.map(toDTO),
      revenueThisMonth: orders
        .filter(
          (o) =>
            o.paymentStatus === 'PAID' &&
            o.createdAt >= new Date(new Date().getFullYear(), new Date().getMonth(), 1)
        )
        .reduce((sum, o) => sum + o.totalAmount * PARTNER_REVENUE_SHARE, 0),
    });
  } catch (error) {
    console.error('Get partner orders error:', error);
    return NextResponse.json({ error: 'Failed to fetch partner orders' }, { status: 500 });
  }
}
