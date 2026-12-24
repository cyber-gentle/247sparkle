import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { notifyOrderStatusChange, sendDropoffInstructions } from '@/lib/order-notifications';
import { isDropoffOrder } from '@/lib/dropoff';
import { raiseAdminAttention } from '@/lib/admin-alerts';
import { findNextPartner, offerOrderToPartner } from '@/lib/partner-routing';
import { sendPartnerNewOrderNotice } from '@/lib/partner-order-notifications';

const DECLINE_REASON_MAX = 240;

const acceptSchema = z.object({
  action: z.enum(['ACCEPT', 'DECLINE']),
  // Required on DECLINE so an admin can see why the order moved on; ignored on
  // ACCEPT, which needs no explanation.
  reason: z.string().trim().max(DECLINE_REASON_MAX).optional(),
});

/**
 * PUT /api/partner/orders/[id]/accept - a routed partner accepts or declines.
 *
 * Accepting records the time so the shop can be shown the order is theirs.
 * Declining returns the order to the routing pool: the partner assignment is
 * cleared and the order is offered to another available shop. Both actions
 * are guarded so a double tap cannot accept an order after declining it.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimitRequest(request, 'partner-mutation', RATE_LIMIT_POLICIES.mutation);
  if (limited) return limited;

  const auth = await requireRole(request, ['PARTNER']);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const { action, reason } = acceptSchema.parse(await request.json());

    if (action === 'DECLINE' && !reason) {
      return NextResponse.json(
        { error: 'Tell us why you cannot take this order' },
        { status: 400 }
      );
    }

    const partner = await prisma.partner.findUnique({
      where: { userId: auth.session.userId },
      select: { id: true, approvalStatus: true },
    });
    if (!partner) return NextResponse.json({ error: 'Partner not found' }, { status: 404 });
    if (partner.approvalStatus !== 'APPROVED') {
      return NextResponse.json({ error: 'Partner account is not approved' }, { status: 403 });
    }

    const order = await prisma.order.findFirst({
      where: { id, partnerId: partner.id },
      select: {
        id: true,
        status: true,
        partnerAcceptedAt: true,
        partnerRejectedAt: true,
        declinedPartnerIds: true,
        serviceType: true,
        pickupOption: true,
      },
    });
    if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    const dropoff = isDropoffOrder(order);
    // A drop-off order is waiting for its shop straight after payment; every
    // other order only reaches a shop once a rider has the items.
    const answerable =
      order.status === 'PICKED_UP' ||
      order.status === 'IN_CLEANING' ||
      (dropoff && order.status === 'PAID_UNASSIGNED');
    if (!answerable) {
      return NextResponse.json(
        { error: 'Only orders waiting for the shop can be accepted' },
        { status: 409 }
      );
    }

    if (action === 'DECLINE' && order.status === 'IN_CLEANING') {
      return NextResponse.json(
        { error: 'The items are already at your shop — contact support to reassign this order' },
        { status: 409 }
      );
    }

    if (action === 'ACCEPT') {
      const updated = await prisma.order.updateMany({
        where: { id, partnerId: partner.id, partnerAcceptedAt: null, partnerRejectedAt: null },
        data: { partnerAcceptedAt: new Date(), partnerResponseDueAt: null },
      });
      if (updated.count === 0) {
        return NextResponse.json({ error: 'Order was already answered' }, { status: 409 });
      }
      await prisma.auditLog.create({
        data: {
          action: 'PARTNER_ACCEPTED_ORDER',
          entityType: 'ORDER',
          entityId: id,
          userId: auth.session.userId,
          changes: JSON.stringify({ partnerId: partner.id }),
        },
      });
      // The customer is told where to go only now, once a shop has said yes.
      if (dropoff) void sendDropoffInstructions(id).catch(() => undefined);
      return NextResponse.json({ message: 'Order accepted' });
    }

    // DECLINE: only the unanswered routing can be declined.
    const excluded = [...new Set([...order.declinedPartnerIds, partner.id])];
    const declineReason = (reason ?? '').slice(0, DECLINE_REASON_MAX);
    const declined = await prisma.order.updateMany({
      where: {
        id,
        partnerId: partner.id,
        partnerAcceptedAt: null,
        status: { not: 'IN_CLEANING' },
      },
      data: {
        partnerId: null,
        partnerRejectedAt: new Date(),
        // Keep the reason on the order so an admin can see why it moved on.
        // The next shop's offer clears it again.
        partnerRejectReason: declineReason,
        partnerResponseDueAt: null,
        // Saved now, so no later offer can come back to this shop.
        declinedPartnerIds: { set: excluded },
      },
    });
    if (declined.count === 0) {
      return NextResponse.json(
        { error: 'Order is already accepted — contact support to reassign it' },
        { status: 409 }
      );
    }

    // Offer the order to the next available shop straight away, skipping every
    // shop it has already been through so it cannot bounce back and forth.
    const next = await findNextPartner({ excludeIds: excluded });
    let reoffered = false;
    if (next) {
      reoffered = await offerOrderToPartner({
        orderId: id,
        partnerId: next.id,
        previousPartnerId: null,
      });
      if (reoffered) {
        if (order.status === 'PICKED_UP') {
          await notifyOrderStatusChange(id, 'PICKED_UP');
        }
        void sendPartnerNewOrderNotice(id).catch(() => undefined);
      }
    }
    // Every shop has now declined or is unavailable: an admin has to route it.
    if (!reoffered) {
      void raiseAdminAttention(id, dropoff ? 'NO_PARTNER_FOR_DROPOFF' : 'NO_PARTNER_AVAILABLE');
    }

    await prisma.auditLog.create({
      data: {
        action: 'PARTNER_DECLINED_ORDER',
        entityType: 'ORDER',
        entityId: id,
        userId: auth.session.userId,
        changes: JSON.stringify({ partnerId: partner.id, reroutedTo: next?.id ?? null }),
      },
    });

    return NextResponse.json({
      message: next ? 'Order declined and offered to another shop' : 'Order declined',
    });
  } catch (error) {
    console.error('Partner accept/decline error:', error);
    return NextResponse.json({ error: 'Failed to update order' }, { status: 500 });
  }
}
