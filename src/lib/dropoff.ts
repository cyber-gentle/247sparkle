import prisma from '@/lib/db';
import { logger } from '@/lib/logger';
import { raiseAdminAttention } from '@/lib/admin-alerts';
import { findPartnerForOrder, offerOrderToPartner } from '@/lib/partner-routing';
import { sendPartnerNewOrderNotice } from '@/lib/partner-order-notifications';

/**
 * Drop-off laundry: the customer takes the items to a shop and collects them
 * again, so no rider is involved in either direction.
 *
 *   paid -> shop is offered the order (accept / decline / lapse, as ever)
 *        -> shop accepts; the customer is told where to go
 *        -> shop marks the items received      (IN_CLEANING)
 *        -> shop marks them ready              (OUT_FOR_DELIVERY, "ready to collect")
 *        -> shop marks them collected          (COMPLETED, shop's earning recorded)
 *
 * The statuses are the ones the rest of the system already understands; only
 * who moves the order between them changes.
 */
export const PARTNER_DROPOFF = 'PARTNER_DROPOFF';

/**
 * Only an explicit drop-off choice counts. An order with no pickup option is an
 * older home-pickup order and keeps the rider flow.
 */
export function isDropoffOrder(order: {
  serviceType?: string | null;
  pickupOption?: string | null;
}): boolean {
  return order.serviceType === 'LAUNDRY' && order.pickupOption === PARTNER_DROPOFF;
}

/**
 * Offer an order that needs a shop and has none to the least-busy available
 * one: a drop-off order once it is paid, or a home pickup the rider already has.
 *
 * Returns true when a shop now holds the offer. When nobody is available the
 * order stays unrouted and the admins are told once; the sweep retries it, so
 * a shop coming back to Available picks it up without anyone touching it.
 */
export async function routeOrderToShop(orderId: string, now: Date = new Date()): Promise<boolean> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      status: true,
      paymentStatus: true,
      serviceType: true,
      pickupOption: true,
      partnerId: true,
      declinedPartnerIds: true,
    },
  });
  if (
    !order ||
    order.serviceType !== 'LAUNDRY' ||
    order.status !== (isDropoffOrder(order) ? 'PAID_UNASSIGNED' : 'PICKED_UP') ||
    order.paymentStatus !== 'PAID' ||
    order.partnerId
  ) {
    return false;
  }

  const dropoff = isDropoffOrder(order);
  const partner = await findPartnerForOrder({
    orderId,
    declinedPartnerIds: order.declinedPartnerIds,
    now,
  });
  if (!partner) {
    void raiseAdminAttention(orderId, dropoff ? 'NO_PARTNER_FOR_DROPOFF' : 'NO_PARTNER_AVAILABLE');
    return false;
  }

  const offered = await offerOrderToPartner({ orderId, partnerId: partner.id, now });
  if (!offered) return false;

  await prisma.auditLog.create({
    data: {
      action: 'PARTNER_AUTO_ASSIGNED',
      entityType: 'ORDER',
      entityId: orderId,
      changes: JSON.stringify({
        partnerId: partner.id,
        strategy: 'fewest-active-orders',
        dropoff,
      }),
    },
  });

  // Best effort: the order is routed whether or not the email goes out.
  void sendPartnerNewOrderNotice(orderId, now).catch((error) =>
    logger.warn('partner_notice_failed', {
      orderId,
      error: error instanceof Error ? error.message : 'unknown',
    })
  );
  return true;
}

export interface ShopSweepResult {
  examined: number;
  routed: number;
  stillWaiting: number;
}

/**
 * Retry every paid laundry order that is waiting for a shop. Catches an order
 * whose immediate routing failed, one that found nobody at the time, one a shop
 * declined while the others were busy, and one every shop has let lapse.
 */
export async function sweepOrdersWithoutShop(now: Date = new Date()): Promise<ShopSweepResult> {
  const waiting = await prisma.order.findMany({
    where: {
      serviceType: 'LAUNDRY',
      paymentStatus: 'PAID',
      partnerId: null,
      OR: [{ status: 'PAID_UNASSIGNED', pickupOption: PARTNER_DROPOFF }, { status: 'PICKED_UP' }],
    },
    select: { id: true },
    orderBy: { updatedAt: 'asc' },
    take: 100,
  });

  const result: ShopSweepResult = { examined: waiting.length, routed: 0, stillWaiting: 0 };
  for (const order of waiting) {
    if (await routeOrderToShop(order.id, now)) result.routed += 1;
    else result.stillWaiting += 1;
  }
  if (result.examined > 0) logger.info('shop_routing_sweep', { ...result });
  return result;
}
