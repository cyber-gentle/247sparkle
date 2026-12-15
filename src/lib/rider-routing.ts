import prisma from '@/lib/db';
import { logger } from '@/lib/logger';
import { sendEmail } from '@/lib/email';
import { assignRiderToPaidOrder } from '@/lib/order-integrity';
import { notifyOrderStatusChange } from '@/lib/order-notifications';
import { raiseAdminAttention } from '@/lib/admin-alerts';
import { formatOrderNumber } from '@/lib/order-utils';

/**
 * Automatic rider for the return delivery.
 *
 * When a shop finishes cleaning, the order is waiting to go back to the
 * customer. The pickup leg is claimed by riders from the open-jobs list, but
 * a return leg never appears there, so it waited for an admin to notice it.
 * This picks a rider the way shops are picked: the least busy rider who is on
 * duty. When nobody is on duty it leaves the order alone and tells the admins,
 * which is the one case that genuinely needs a person.
 */

/** Orders a rider is already carrying. */
export const RIDER_ACTIVE_STATUSES = [
  'RIDER_ASSIGNED',
  'PICKED_UP',
  'IN_CLEANING',
  'OUT_FOR_DELIVERY',
] as const;

export async function findNextRider(): Promise<{ id: string } | null> {
  const candidates = await prisma.rider.findMany({
    where: { approvalStatus: 'APPROVED', availabilityStatus: 'WORKING' },
    select: {
      id: true,
      _count: {
        select: { assignedOrders: { where: { status: { in: [...RIDER_ACTIVE_STATUSES] } } } },
      },
    },
    orderBy: { id: 'asc' },
  });
  if (candidates.length === 0) return null;

  // Fewest open orders wins; the id order keeps ties deterministic.
  const best = candidates.reduce((winner, candidate) =>
    candidate._count.assignedOrders < winner._count.assignedOrders ? candidate : winner
  );
  return { id: best.id };
}

async function tellRider(riderId: string, orderId: string): Promise<void> {
  const rider = await prisma.rider.findUnique({
    where: { id: riderId },
    select: { user: { select: { email: true, fullName: true } } },
  });
  if (!rider?.user.email) return;
  const label = formatOrderNumber(orderId);
  const base = (process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://www.247sparkle.com').replace(
    /\/$/,
    ''
  );
  await sendEmail({
    to: rider.user.email,
    subject: `Delivery assigned: order ${label} — 247Sparkle`,
    text: [
      `Hello ${rider.user.fullName},`,
      '',
      `Order ${label} has been cleaned and is ready to go back to the customer. It has been assigned to you.`,
      '',
      `Open your job: ${base}/rider/dashboard`,
      '',
      '— 247Sparkle Laundry & Cleaning Services',
    ].join('\n'),
    html: `
      <p>Hello ${rider.user.fullName},</p>
      <p>Order <strong>${label}</strong> has been cleaned and is ready to go back to the customer. It has been assigned to you.</p>
      <p><a href="${base}/rider/dashboard">Open your job</a></p>
      <p>&mdash; 247Sparkle Laundry &amp; Cleaning Services</p>
    `,
  });
}

export type ReturnAssignment = { assigned: true; riderId: string } | { assigned: false };

/**
 * Try to give a ready order a rider. Safe to call repeatedly and concurrently:
 * the claim only succeeds while the order still has no rider, so it can never
 * overwrite a rider an admin chose in the meantime.
 */
export async function autoAssignReturnRider(
  orderId: string,
  actorUserId: string | null = null
): Promise<ReturnAssignment> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { status: true, paymentStatus: true, riderId: true, serviceType: true },
  });
  if (
    !order ||
    order.serviceType !== 'LAUNDRY' ||
    order.status !== 'OUT_FOR_DELIVERY' ||
    order.paymentStatus !== 'PAID' ||
    order.riderId
  ) {
    return { assigned: false };
  }

  const rider = await findNextRider();
  if (!rider) {
    await raiseAdminAttention(orderId, 'NO_RIDER_FOR_RETURN');
    return { assigned: false };
  }

  const assigned = await assignRiderToPaidOrder({
    orderId,
    riderId: rider.id,
    actorUserId,
    onlyIfUnassigned: true,
  });
  if (!assigned) return { assigned: false };

  await prisma.auditLog.create({
    data: {
      action: 'RETURN_RIDER_AUTO_ASSIGNED',
      entityType: 'ORDER',
      entityId: orderId,
      userId: actorUserId,
      changes: JSON.stringify({ riderId: rider.id, strategy: 'fewest-active-orders' }),
    },
  });

  // Best effort: the assignment is committed whether or not mail works.
  await notifyOrderStatusChange(orderId, 'OUT_FOR_DELIVERY').catch(() => undefined);
  void tellRider(rider.id, orderId).catch((error) =>
    logger.warn('rider_assignment_notice_failed', {
      orderId,
      error: error instanceof Error ? error.message : 'unknown',
    })
  );

  return { assigned: true, riderId: rider.id };
}

export interface ReturnSweepResult {
  examined: number;
  assigned: number;
  stillWaiting: number;
}

/**
 * Retry every ready order that still has no rider. Covers the moment a rider
 * goes on duty after the shop finished, and re-checks anything that slipped
 * past the immediate attempt.
 */
export async function sweepReturnDeliveries(): Promise<ReturnSweepResult> {
  const waiting = await prisma.order.findMany({
    where: {
      status: 'OUT_FOR_DELIVERY',
      serviceType: 'LAUNDRY',
      paymentStatus: 'PAID',
      riderId: null,
    },
    select: { id: true },
    orderBy: { updatedAt: 'asc' },
    take: 100,
  });

  const result: ReturnSweepResult = { examined: waiting.length, assigned: 0, stillWaiting: 0 };
  for (const order of waiting) {
    const outcome = await autoAssignReturnRider(order.id);
    if (outcome.assigned) result.assigned += 1;
    else result.stillWaiting += 1;
  }
  return result;
}
