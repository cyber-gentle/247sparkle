import prisma from '@/lib/db';
import { logger } from '@/lib/logger';
import { sendEmail } from '@/lib/email';
import { describeBooking } from '@/lib/booking-schedule';
import { recordRiderAcceptance, assignRiderToPaidOrder } from '@/lib/order-integrity';
import { notifyOrderStatusChange } from '@/lib/order-notifications';
import { raiseAdminAttention } from '@/lib/admin-alerts';
import { formatOrderNumber } from '@/lib/order-utils';
import { RIDER_RESPONSE_WINDOW_MS } from '@/lib/order-state';

/**
 * Offering a leg to a rider, and what happens next.
 *
 * Every rider who is given a leg by someone else (an admin, or the system for
 * the return trip) is OFFERED it. The order does not move until they accept.
 * If they decline, or let RIDER_RESPONSE_WINDOW_MS pass, it goes to the next
 * rider on duty automatically. Only when nobody is left does it stop and tell
 * the admins, which is the one case that genuinely needs a person.
 *
 * A rider claiming from the open-jobs list is not covered here: claiming is
 * accepting, and that path commits them immediately.
 */

/** Orders a rider is already carrying. */
export const RIDER_ACTIVE_STATUSES = [
  'RIDER_ASSIGNED',
  'PICKED_UP',
  'IN_CLEANING',
  'OUT_FOR_DELIVERY',
] as const;

/** The statuses in which a rider can be holding an unanswered offer. */
const OFFER_STATUSES = ['RIDER_ASSIGNED', 'OUT_FOR_DELIVERY'] as const;

type Leg = 'PICKUP' | 'RETURN';

export async function findNextRider({ excludeIds = [] }: { excludeIds?: string[] } = {}): Promise<{
  id: string;
} | null> {
  const candidates = await prisma.rider.findMany({
    where: {
      approvalStatus: 'APPROVED',
      availabilityStatus: 'WORKING',
      ...(excludeIds.length > 0 ? { id: { notIn: excludeIds } } : {}),
    },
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

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://www.247sparkle.com').replace(
    /\/$/,
    ''
  );
}

/** Tell a rider a job is waiting for their answer, and how long they have. */
async function tellRiderOffered(riderId: string, orderId: string, leg: Leg): Promise<void> {
  const rider = await prisma.rider.findUnique({
    where: { id: riderId },
    select: { user: { select: { email: true, fullName: true } } },
  });
  if (!rider?.user.email) return;
  const label = formatOrderNumber(orderId);
  // The rider is deciding whether they can make it, so say when it is for.
  const order =
    leg === 'PICKUP'
      ? await prisma.order.findUnique({
          where: { id: orderId },
          select: { serviceType: true, scheduledDate: true, scheduledTime: true },
        })
      : null;
  const pickup = order ? describeBooking(order)?.when : null;
  const minutes = Math.round(RIDER_RESPONSE_WINDOW_MS / 60_000);
  const what =
    leg === 'RETURN'
      ? 'has been cleaned and is ready to go back to the customer'
      : 'is waiting to be collected from the customer';
  const link = `${siteUrl()}/rider/dashboard`;
  await sendEmail({
    to: rider.user.email,
    subject: `Job offered: order ${label}. Please accept or decline — 247Sparkle`,
    text: [
      `Hello ${rider.user.fullName},`,
      '',
      `Order ${label} ${what}, and it has been offered to you.`,
      ...(pickup ? [`Pickup: ${pickup}`] : []),
      `Please accept or decline within ${minutes} minutes. If you do not answer, it is offered to another rider. The order does not move until a rider accepts.`,
      '',
      `Answer here: ${link}`,
      '',
      '— 247Sparkle Laundry & Cleaning Services',
    ].join('\n'),
    html: `
      <p>Hello ${rider.user.fullName},</p>
      <p>Order <strong>${label}</strong> ${what}, and it has been offered to you.</p>
      ${pickup ? `<p><strong>Pickup:</strong> ${pickup}</p>` : ''}
      <p>Please accept or decline within ${minutes} minutes. If you do not answer, it is offered to another rider. The order does not move until a rider accepts.</p>
      <p><a href="${link}">Answer in your dashboard</a></p>
      <p>&mdash; 247Sparkle Laundry &amp; Cleaning Services</p>
    `,
  });
}

/** Tell a rider an admin has taken a job off them, so they do not turn up for it. */
export async function tellRiderReleased(riderId: string, orderId: string): Promise<void> {
  const rider = await prisma.rider.findUnique({
    where: { id: riderId },
    select: { user: { select: { email: true, fullName: true } } },
  });
  if (!rider?.user.email) return;
  const label = formatOrderNumber(orderId);
  const message = `Order ${label} has been taken off your list and will go to another rider. Please do not collect or deliver it. If you already have the items, contact us straight away.`;
  await sendEmail({
    to: rider.user.email,
    subject: `Order ${label} is no longer yours — 247Sparkle`,
    text: [
      `Hello ${rider.user.fullName},`,
      '',
      message,
      '',
      '— 247Sparkle Laundry & Cleaning Services',
    ].join('\n'),
    html: `
      <p>Hello ${rider.user.fullName},</p>
      <p>${message}</p>
      <p>&mdash; 247Sparkle Laundry &amp; Cleaning Services</p>
    `,
  });
}

const NO_RIDER_REASON = {
  PICKUP: 'NO_RIDER_FOR_PICKUP',
  RETURN: 'NO_RIDER_FOR_RETURN',
} as const;

/**
 * Offer a leg to the least busy rider who is on duty and has not already said
 * no to it. Returns false when it could not be offered, and tells the admins.
 */
async function offerToNextRider(
  orderId: string,
  leg: Leg,
  actorUserId: string | null
): Promise<boolean> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      status: true,
      paymentStatus: true,
      riderId: true,
      serviceType: true,
      pickupOption: true,
      declinedRiderIds: true,
    },
  });
  const expectedStatus = leg === 'RETURN' ? 'OUT_FOR_DELIVERY' : 'PAID_UNASSIGNED';
  if (
    !order ||
    order.serviceType !== 'LAUNDRY' ||
    // The customer brings and collects these themselves; no rider is involved.
    order.pickupOption === 'PARTNER_DROPOFF' ||
    order.status !== expectedStatus ||
    order.paymentStatus !== 'PAID' ||
    order.riderId
  ) {
    return false;
  }

  const rider = await findNextRider({ excludeIds: order.declinedRiderIds });
  if (!rider) {
    await raiseAdminAttention(orderId, NO_RIDER_REASON[leg]);
    return false;
  }

  const offered = await assignRiderToPaidOrder({
    orderId,
    riderId: rider.id,
    actorUserId,
    onlyIfUnassigned: true,
  });
  if (!offered) return false;

  await prisma.auditLog.create({
    data: {
      action: 'RIDER_AUTO_OFFERED',
      entityType: 'ORDER',
      entityId: orderId,
      userId: actorUserId,
      changes: JSON.stringify({ riderId: rider.id, leg, strategy: 'fewest-active-orders' }),
    },
  });

  void tellRiderOffered(rider.id, orderId, leg).catch((error) =>
    logger.warn('rider_offer_notice_failed', {
      orderId,
      error: error instanceof Error ? error.message : 'unknown',
    })
  );
  return true;
}

export type ReturnAssignment = { assigned: true; riderId: string } | { assigned: false };

/**
 * A shop has finished: offer the return trip to a rider. Safe to call
 * repeatedly and concurrently; it only acts while the order has no rider, so
 * it can never replace one an admin chose.
 */
export async function autoAssignReturnRider(
  orderId: string,
  actorUserId: string | null = null
): Promise<ReturnAssignment> {
  const offered = await offerToNextRider(orderId, 'RETURN', actorUserId);
  if (!offered) return { assigned: false };
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { riderId: true },
  });
  return order?.riderId ? { assigned: true, riderId: order.riderId } : { assigned: false };
}

/** Take a rider off an unanswered offer, remembering they said no. */
async function releaseOffer(
  orderId: string,
  riderId: string,
  action: 'RIDER_DECLINED_JOB' | 'RIDER_OFFER_EXPIRED',
  actorUserId: string | null,
  reason?: string
): Promise<Leg | null> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { status: true, declinedRiderIds: true },
  });
  if (!order || !(OFFER_STATUSES as readonly string[]).includes(order.status)) return null;

  const leg: Leg = order.status === 'RIDER_ASSIGNED' ? 'PICKUP' : 'RETURN';
  const declined = [...new Set([...order.declinedRiderIds, riderId])];

  // A pickup that nobody has accepted goes back to the open list.
  const released = await prisma.order.updateMany({
    where: { id: orderId, riderId, riderAcceptedAt: null, status: order.status },
    data: {
      riderId: null,
      riderResponseDueAt: null,
      declinedRiderIds: { set: declined },
      ...(leg === 'PICKUP' ? { status: 'PAID_UNASSIGNED' } : {}),
    },
  });
  if (released.count !== 1) return null;

  await prisma.auditLog.create({
    data: {
      action,
      entityType: 'ORDER',
      entityId: orderId,
      userId: actorUserId,
      changes: JSON.stringify({ riderId, leg, ...(reason ? { reason } : {}) }),
    },
  });
  return leg;
}

/** A rider says no. The job goes straight to the next rider on duty. */
export async function declineRiderOffer({
  orderId,
  riderId,
  actorUserId,
  reason,
}: {
  orderId: string;
  riderId: string;
  actorUserId: string;
  reason?: string;
}): Promise<{ declined: boolean }> {
  const leg = await releaseOffer(orderId, riderId, 'RIDER_DECLINED_JOB', actorUserId, reason);
  if (!leg) return { declined: false };
  await offerToNextRider(orderId, leg, null);
  return { declined: true };
}

/**
 * A rider says yes. The leg is theirs from here: only now does the order get a
 * commission row, the rider become busy, and the customer hear that a rider is
 * on the way. Returns null when the offer is no longer theirs (it lapsed, or
 * an admin changed it).
 */
export async function acceptRiderOffer({
  orderId,
  riderId,
  actorUserId,
}: {
  orderId: string;
  riderId: string;
  actorUserId: string;
}): Promise<{ id: string; status: string } | null> {
  const accepted = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: { status: true },
    });
    if (!order || !(OFFER_STATUSES as readonly string[]).includes(order.status)) return null;

    const claimed = await tx.order.updateMany({
      where: {
        id: orderId,
        riderId,
        riderAcceptedAt: null,
        paymentStatus: 'PAID',
        status: order.status,
      },
      data: { riderAcceptedAt: new Date(), riderResponseDueAt: null },
    });
    if (claimed.count !== 1) return null;

    await recordRiderAcceptance(tx, { orderId, riderId, actorUserId });
    return { id: orderId, status: order.status };
  });
  if (!accepted) return null;

  // Best effort: the acceptance is already committed.
  await notifyOrderStatusChange(
    orderId,
    accepted.status === 'OUT_FOR_DELIVERY' ? 'OUT_FOR_DELIVERY' : 'RIDER_ASSIGNED'
  ).catch(() => undefined);
  return accepted;
}

export interface OfferSweepResult {
  examined: number;
  moved: number;
}

/**
 * Move on any offer whose rider let the window pass. An offer with no deadline
 * at all is treated as lapsed too, because NULL < now() is never true and it
 * would otherwise wait forever.
 */
export async function expireRiderOffers(now: Date = new Date()): Promise<OfferSweepResult> {
  const overdue = await prisma.order.findMany({
    where: {
      status: { in: [...OFFER_STATUSES] },
      serviceType: 'LAUNDRY',
      paymentStatus: 'PAID',
      riderId: { not: null },
      riderAcceptedAt: null,
      OR: [{ riderResponseDueAt: { lt: now } }, { riderResponseDueAt: null }],
    },
    select: { id: true, riderId: true },
    orderBy: { riderResponseDueAt: 'asc' },
    take: 100,
  });

  const result: OfferSweepResult = { examined: overdue.length, moved: 0 };
  for (const order of overdue) {
    if (!order.riderId) continue;
    const leg = await releaseOffer(order.id, order.riderId, 'RIDER_OFFER_EXPIRED', null);
    if (!leg) continue;
    result.moved += 1;
    await offerToNextRider(order.id, leg, null);
  }
  return result;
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
      // NULL (older orders) means home pickup, so it must stay in.
      OR: [{ pickupOption: null }, { pickupOption: { not: 'PARTNER_DROPOFF' } }],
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
