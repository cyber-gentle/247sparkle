import prisma from '@/lib/db';
import { logger } from '@/lib/logger';
import {
  findNextPartner,
  offerOrderToPartner,
  PARTNER_REROUTABLE_STATUSES,
} from '@/lib/partner-routing';
import { sendPartnerNewOrderNotice } from '@/lib/partner-order-notifications';
import { raiseAdminAttention } from '@/lib/admin-alerts';
import { isDropoffOrder } from '@/lib/dropoff';

/**
 * Re-route orders whose response window lapsed.
 *
 * Routing stamps `partnerResponseDueAt`, but nothing used to act on it, so an
 * order sent to a shop that never answered stayed with that shop forever and
 * the customer's clothes went nowhere. This sweep is that missing half: any
 * order still unanswered past its deadline is taken off that shop and offered
 * to the next one, or left unassigned for an admin when nobody is left.
 *
 * Safe to run as often as you like. Each order is claimed with a conditional
 * update, so two overlapping runs cannot re-route the same order twice.
 */
export interface ExpirySweepResult {
  examined: number;
  rerouted: number;
  unassigned: number;
  skipped: number;
}

export async function expirePartnerResponses(now: Date = new Date()): Promise<ExpirySweepResult> {
  const overdue = await prisma.order.findMany({
    where: {
      status: { in: [...PARTNER_REROUTABLE_STATUSES] },
      partnerId: { not: null },
      partnerAcceptedAt: null,
      partnerRejectedAt: null,
      // A routed order with no deadline at all is swept too. That covers
      // orders routed before the deadline column existed, and any path that
      // forgot to stamp one: without this they would wait forever, because
      // NULL < now() is never true.
      OR: [{ partnerResponseDueAt: { lt: now } }, { partnerResponseDueAt: null }],
    },
    select: {
      id: true,
      status: true,
      partnerId: true,
      declinedPartnerIds: true,
      partnerResponseDueAt: true,
      serviceType: true,
      pickupOption: true,
    },
    orderBy: { partnerResponseDueAt: 'asc' },
    take: 200,
  });

  const result: ExpirySweepResult = {
    examined: overdue.length,
    rerouted: 0,
    unassigned: 0,
    skipped: 0,
  };

  for (const order of overdue) {
    if (!order.partnerId) {
      result.skipped += 1;
      continue;
    }

    // Claim the lapse. The `partnerResponseDueAt: { lt: now }` guard makes this
    // a compare-and-set: if the partner accepts between the read and this write,
    // the update matches nothing and we leave the accepted order alone.
    const lapsed = await prisma.order.updateMany({
      where: {
        id: order.id,
        partnerId: order.partnerId,
        // The rider may have handed the items over since the read above.
        status: { in: [...PARTNER_REROUTABLE_STATUSES] },
        partnerAcceptedAt: null,
        partnerRejectedAt: null,
        OR: [{ partnerResponseDueAt: { lt: now } }, { partnerResponseDueAt: null }],
      },
      data: {
        partnerId: null,
        partnerAcceptedAt: null,
        partnerRejectedAt: now,
        partnerRejectReason: order.partnerResponseDueAt
          ? 'Response window lapsed'
          : 'No response window recorded',
        partnerResponseDueAt: null,
        declinedPartnerIds: { set: [...new Set([...order.declinedPartnerIds, order.partnerId])] },
      },
    });

    if (lapsed.count !== 1) {
      result.skipped += 1;
      continue;
    }

    const next = await findNextPartner({
      excludeIds: [...order.declinedPartnerIds, order.partnerId],
    });

    if (next) {
      const offered = await offerOrderToPartner({
        orderId: order.id,
        partnerId: next.id,
        previousPartnerId: null,
        now,
      });
      if (offered) {
        result.rerouted += 1;
        await prisma.auditLog.create({
          data: {
            action: 'PARTNER_RESPONSE_EXPIRED',
            entityType: 'ORDER',
            entityId: order.id,
            changes: JSON.stringify({
              previousPartnerId: order.partnerId,
              reroutedTo: next.id,
            }),
          },
        });
        // Best effort: the order is already routed whether or not mail works.
        void sendPartnerNewOrderNotice(order.id, now).catch((error) =>
          logger.warn('partner_notice_failed', {
            orderId: order.id,
            error: error instanceof Error ? error.message : 'unknown',
          })
        );
        continue;
      }
    }

    // Nobody left to offer it to. Leave it unassigned and visible to an admin
    // rather than bouncing it between the same shops forever.
    result.unassigned += 1;
    await prisma.auditLog.create({
      data: {
        action: 'PARTNER_RESPONSE_EXPIRED',
        entityType: 'ORDER',
        entityId: order.id,
        changes: JSON.stringify({
          previousPartnerId: order.partnerId,
          reroutedTo: null,
          reason: 'NO_AVAILABLE_PARTNER',
        }),
      },
    });
    // Awaited so the sweep that runs next sees it and does not send it twice.
    await raiseAdminAttention(
      order.id,
      isDropoffOrder(order) ? 'NO_PARTNER_FOR_DROPOFF' : 'NO_PARTNER_AVAILABLE'
    );
  }

  if (result.examined > 0) {
    logger.info('partner_response_sweep', { ...result });
  }
  return result;
}
