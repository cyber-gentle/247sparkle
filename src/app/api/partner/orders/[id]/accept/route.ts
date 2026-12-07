import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { notifyOrderStatusChange } from '@/lib/order-notifications';

const acceptSchema = z.object({ action: z.enum(['ACCEPT', 'DECLINE']) });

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
    const { action } = acceptSchema.parse(await request.json());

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
      select: { id: true, status: true, partnerAcceptedAt: true, partnerRejectedAt: true },
    });
    if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    if (order.status !== 'PICKED_UP' && order.status !== 'IN_CLEANING') {
      return NextResponse.json(
        { error: 'Only orders waiting for the shop can be accepted' },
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
      return NextResponse.json({ message: 'Order accepted' });
    }

    // DECLINE: only the unanswered routing can be declined.
    const declined = await prisma.order.updateMany({
      where: { id, partnerId: partner.id, partnerAcceptedAt: null },
      data: {
        partnerId: null,
        partnerRejectedAt: new Date(),
        partnerResponseDueAt: null,
      },
    });
    if (declined.count === 0) {
      return NextResponse.json(
        { error: 'Order is already accepted — contact support to reassign it' },
        { status: 409 }
      );
    }

    // Offer the order to the next available shop straight away.
    const next = await prisma.partner.findFirst({
      where: {
        approvalStatus: 'APPROVED',
        workloadStatus: 'AVAILABLE',
        id: { not: partner.id },
      },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    if (next) {
      await prisma.order.updateMany({
        where: { id, partnerId: null },
        data: {
          partnerId: next.id,
          partnerAcceptedAt: null,
          partnerRejectedAt: null,
          partnerRejectReason: null,
          partnerResponseDueAt: new Date(Date.now() + 3 * 60 * 60 * 1000),
        },
      });
      if (order.status === 'PICKED_UP') {
        await notifyOrderStatusChange(id, 'PICKED_UP');
      }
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
