import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { transitionPaidOrder } from '@/lib/order-integrity';
import { notifyOrderStatusChange } from '@/lib/order-notifications';
import { isDropoffOrder } from '@/lib/dropoff';
import {
  canTransitionOrder,
  LAUNDRY_FULFILMENT_STATUSES,
  ON_SITE_STATUSES,
  type OrderStatus,
} from '@/lib/order-state';

// SCHEDULED / IN_PROGRESS are the on-site track (fumigation, cleaning);
// PICKED_UP → OUT_FOR_DELIVERY is the laundry track. COMPLETED is shared.
const updateStatusSchema = z.object({
  status: z.enum([
    'PICKED_UP',
    'IN_CLEANING',
    'OUT_FOR_DELIVERY',
    'SCHEDULED',
    'IN_PROGRESS',
    'COMPLETED',
  ]),
  // The shop shown to the rider when they confirmed a handover.
  partnerId: z.string().optional(),
});

/**
 * POST /api/orders/[id]/status - Update order status
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimitRequest(
    request,
    'order-status-mutation',
    RATE_LIMIT_POLICIES.mutation
  );
  if (limited) return limited;

  const auth = await requireRole(request, ['RIDER', 'ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const userId = auth.session.userId;
    const userRole = auth.session.role;

    const body = await request.json();
    const { status, partnerId: shownPartnerId } = updateStatusSchema.parse(body);

    // Get the order
    const order = await prisma.order.findUnique({
      where: { id },
      include: { rider: true, partner: { select: { businessName: true } } },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    // Check authorization - rider updating their own order or admin
    if (userRole === 'RIDER') {
      if (order.rider?.userId !== userId) {
        return NextResponse.json({ error: 'Forbidden - not your order' }, { status: 403 });
      }
      // Scheduling on-site services is an admin decision; riders only
      // progress laundry pickup/delivery steps.
      if ((ON_SITE_STATUSES as readonly string[]).includes(status)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }

      // Rider cannot mark delivered to partner if no partner has been assigned yet
      if (status === 'IN_CLEANING' && !order.partnerId) {
        return NextResponse.json(
          {
            error:
              'Cannot mark as delivered to partner: No partner shop has been assigned to this order yet.',
          },
          { status: 400 }
        );
      }

      // The order can move to another shop while the rider is on the way. Do not
      // record the handover against a shop they never went to.
      if (status === 'IN_CLEANING' && shownPartnerId && shownPartnerId !== order.partnerId) {
        return NextResponse.json(
          {
            error: `This order has moved to ${order.partner?.businessName ?? 'another shop'}. Take the items there, or contact support if you have already handed them over.`,
            code: 'PARTNER_CHANGED',
          },
          { status: 409 }
        );
      }

      // Only the assigned cleaning partner (or admin) can mark an in-cleaning order ready
      if (status === 'OUT_FOR_DELIVERY') {
        return NextResponse.json(
          { error: 'Only the assigned partner or admin can mark cleaning ready for delivery' },
          { status: 403 }
        );
      }
    } else if (userRole !== 'ADMIN') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // The two fulfilment tracks are mutually exclusive per service type.
    const isLaundry = order.serviceType === 'LAUNDRY';
    if (isLaundry && (ON_SITE_STATUSES as readonly string[]).includes(status)) {
      return NextResponse.json(
        { error: 'Laundry orders follow the pickup and delivery track' },
        { status: 400 }
      );
    }
    if (!isLaundry && (LAUNDRY_FULFILMENT_STATUSES as readonly string[]).includes(status)) {
      return NextResponse.json(
        { error: 'On-site service orders follow the schedule and visit track' },
        { status: 400 }
      );
    }

    if (!canTransitionOrder(order.status, status)) {
      return NextResponse.json(
        { error: `Invalid status transition from ${order.status} to ${status}` },
        { status: 409 }
      );
    }

    // Payment straight to cleaning is how a drop-off order starts; any other
    // order must go through a pickup first.
    if (order.status === 'PAID_UNASSIGNED' && status === 'IN_CLEANING' && !isDropoffOrder(order)) {
      return NextResponse.json(
        { error: 'This order needs a pickup before it can go to cleaning' },
        { status: 409 }
      );
    }

    // A rider who was only offered the leg has not agreed to it. Neither they
    // nor an admin can move the order on until they accept.
    if (isLaundry && order.status !== 'IN_CLEANING' && order.riderId && !order.riderAcceptedAt) {
      return NextResponse.json(
        { error: 'The assigned rider has not accepted this job yet' },
        { status: 409 }
      );
    }

    // With no shop on it nobody would be paid and the rider would have nowhere
    // to collect from.
    if (isLaundry && status === 'OUT_FOR_DELIVERY' && !order.partnerId) {
      return NextResponse.json(
        { error: 'Route this order to the shop that has the items first' },
        { status: 409 }
      );
    }

    const updatedOrder = await transitionPaidOrder({
      orderId: id,
      currentStatus: order.status,
      nextStatus: status as OrderStatus,
      actorUserId: userId,
      partnerId: order.partnerId,
    });

    if (!updatedOrder) {
      return NextResponse.json(
        { error: 'Order changed before status could be updated' },
        { status: 409 }
      );
    }

    // Best-effort: the transition is already committed, so a notification
    // failure must never turn a successful update into an error response.
    await notifyOrderStatusChange(id, status as OrderStatus);

    // Auto-issue fumigation certificate when order is completed.
    if (
      status === 'COMPLETED' &&
      order.serviceType === 'FUMIGATION' &&
      order.paymentStatus === 'PAID'
    ) {
      try {
        const existingCert = await prisma.certificate.findUnique({ where: { orderId: id } });
        if (!existingCert) {
          const fullOrder = await prisma.order.findUnique({
            where: { id },
            include: {
              customer: { include: { user: { select: { fullName: true } } } },
              items: true,
            },
          });
          if (fullOrder) {
            const currentYear = new Date().getFullYear();
            const prefix = `SPKFUM-${currentYear}-`;
            for (let attempt = 0; attempt < 3; attempt++) {
              const latestCert = await prisma.certificate.findFirst({
                where: { certificateNumber: { startsWith: prefix } },
                orderBy: { certificateNumber: 'desc' },
              });
              let nextSeq = 1;
              if (latestCert) {
                const num = parseInt(latestCert.certificateNumber.split('-')[2], 10);
                if (!Number.isNaN(num)) nextSeq = num + 1;
              }
              try {
                await prisma.certificate.create({
                  data: {
                    orderId: id,
                    customerId: fullOrder.customerId,
                    certificateNumber: `${prefix}${String(nextSeq).padStart(5, '0')}`,
                    customerName: fullOrder.customer.user.fullName,
                    propertyAddress: (
                      fullOrder.deliveryAddress ||
                      fullOrder.pickupAddress ||
                      'Address not specified'
                    ).trim(),
                    propertyType: (fullOrder.items?.[0]?.itemName || 'Residential Property').trim(),
                    serviceDate: fullOrder.scheduledDate || fullOrder.createdAt,
                  },
                });
                break;
              } catch (err: any) {
                if (err?.code === 'P2002' && attempt < 2) continue;
                throw err;
              }
            }
          }
        }
      } catch (certErr) {
        console.error('Auto-issue certificate error (non-fatal):', certErr);
      }
    }

    return NextResponse.json(
      {
        message: 'Order status updated',
        order: {
          id: updatedOrder.id,
          status: updatedOrder.status,
          updatedAt: updatedOrder.updatedAt,
        },
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('Update order status error:', error);

    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Validation failed', details: error.issues },
        { status: 400 }
      );
    }

    return NextResponse.json({ error: 'Failed to update order status' }, { status: 500 });
  }
}
