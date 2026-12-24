import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/db';
import { koboToNaira } from '@/lib/money';
import {
  assertOrderTransition,
  LAUNDRY_FULFILMENT_STATUSES,
  ON_SITE_STATUSES,
  RIDER_RESPONSE_WINDOW_MS,
  type OrderStatus,
} from '@/lib/order-state';
import { partnerPayoutFromOrder } from '@/lib/commission-rates';
import { RIDER_COMMISSION_KOBO } from '@/lib/commission-rates';
import { logger } from '@/lib/logger';
import { findNextPartner, offerOrderToPartner } from '@/lib/partner-routing';
import { sendPartnerNewOrderNotice } from '@/lib/partner-order-notifications';
import { raiseAdminAttention } from '@/lib/admin-alerts';
import { isDropoffOrder, routeOrderToShop } from '@/lib/dropoff';

type DatabaseTransaction = Prisma.TransactionClient;

export type PaymentConfirmationInput = {
  reference: string;
  amountKobo: number;
  currency?: string;
  status: string;
  eventType: 'charge.success' | 'verification';
  payloadHash?: string;
};

export type PaymentConfirmationResult =
  | {
      ok: true;
      alreadyProcessed: boolean;
      order: Awaited<ReturnType<typeof prisma.order.findUnique>>;
    }
  | { ok: false; reason: 'NOT_SUCCESS' | 'AMOUNT_MISMATCH' | 'CURRENCY_MISMATCH' };

function paymentPayloadHash(input: PaymentConfirmationInput): string {
  return (
    input.payloadHash ??
    crypto
      .createHash('sha256')
      .update(`${input.reference}:${input.amountKobo}:${input.currency ?? ''}:${input.status}`)
      .digest('hex')
  );
}

export async function confirmOrderPayment(
  order: { id: string; totalKobo: number },
  input: PaymentConfirmationInput
): Promise<PaymentConfirmationResult> {
  if (input.status !== 'success') {
    return { ok: false, reason: 'NOT_SUCCESS' };
  }
  if (input.amountKobo !== order.totalKobo) {
    return { ok: false, reason: 'AMOUNT_MISMATCH' };
  }
  if (input.currency && input.currency !== 'NGN') {
    return { ok: false, reason: 'CURRENCY_MISMATCH' };
  }

  const eventIdentity = {
    provider_reference: {
      provider: 'PAYSTACK',
      reference: input.reference,
    },
  };

  try {
    const outcome = await prisma.$transaction(async (tx: DatabaseTransaction) => {
      const existingEvent = await tx.paymentEvent.findUnique({ where: eventIdentity });
      if (existingEvent) {
        return {
          alreadyProcessed: true,
          duplicatePayment: false,
          paidAfterCancel: false,
          order: await tx.order.findUnique({
            where: { id: order.id },
            include: { items: true, customer: true },
          }),
        };
      }

      await tx.paymentEvent.create({
        data: {
          reference: input.reference,
          eventType: input.eventType,
          payloadHash: paymentPayloadHash(input),
          orderId: order.id,
        },
      });

      const settled = await tx.order.updateMany({
        where: { id: order.id, paymentStatus: { not: 'PAID' }, status: { not: 'CANCELLED' } },
        data: {
          paymentStatus: 'PAID',
          // The attempt that was actually paid, which after a retry may not be
          // the latest one. Refunds are made against this reference.
          paystackReference: input.reference,
          status: 'PAID_UNASSIGNED',
          paymentConfirmedAt: new Date(),
        },
      });

      // Paid on a checkout left open after the order was cancelled. Record the
      // money but keep the order cancelled: the customer is owed a refund.
      const paidAfterCancel =
        settled.count === 0 &&
        (
          await tx.order.updateMany({
            where: { id: order.id, paymentStatus: { not: 'PAID' }, status: 'CANCELLED' },
            data: {
              paymentStatus: 'PAID',
              paystackReference: input.reference,
              paymentConfirmedAt: new Date(),
            },
          })
        ).count === 1;
      if (paidAfterCancel) {
        // Puts it back in the admin's list of refunds to send.
        await tx.cancellationRequest.updateMany({
          where: { orderId: order.id },
          data: { status: 'APPROVED' },
        });
      }

      // A new payment for an order that was already paid: the customer has been
      // charged twice and is owed one of them back.
      const duplicatePayment = settled.count === 0 && !paidAfterCancel;

      await tx.auditLog.create({
        data: {
          action: duplicatePayment ? 'DUPLICATE_PAYMENT_RECEIVED' : 'PAYMENT_CONFIRMED',
          entityType: 'ORDER',
          entityId: order.id,
          changes: JSON.stringify({ reference: input.reference, amountKobo: input.amountKobo }),
        },
      });

      return {
        alreadyProcessed: duplicatePayment || paidAfterCancel,
        duplicatePayment,
        paidAfterCancel,
        order: await tx.order.findUnique({
          where: { id: order.id },
          include: { items: true, customer: true },
        }),
      };
    });

    // A paid drop-off order goes straight to a shop: there is no rider leg to
    // wait for. Routing is best effort here (the sweep retries), so a failure
    // can never turn a payment that went through into an error.
    if (!outcome.alreadyProcessed && outcome.order && isDropoffOrder(outcome.order)) {
      await routeOrderToShop(order.id).catch((error) =>
        logger.warn('dropoff_routing_failed', {
          orderId: order.id,
          error: error instanceof Error ? error.message : 'unknown',
        })
      );
    }

    if (outcome.duplicatePayment) {
      void raiseAdminAttention(order.id, 'DUPLICATE_PAYMENT');
    }
    if (outcome.paidAfterCancel) {
      void raiseAdminAttention(order.id, 'PAID_AFTER_CANCEL');
    }

    return { ok: true, alreadyProcessed: outcome.alreadyProcessed, order: outcome.order };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const existingOrder = await prisma.order.findUnique({
        where: { id: order.id },
        include: { items: true, customer: true },
      });
      return { ok: true, alreadyProcessed: true, order: existingOrder };
    }
    throw error;
  }
}

/**
 * Cancel an order nobody has paid for. Returns false when a payment arrived in
 * the meantime, in which case it has to be cancelled as a paid order.
 */
export async function cancelUnpaidOrder(orderId: string, actorUserId: string): Promise<boolean> {
  return prisma.$transaction(async (tx: DatabaseTransaction) => {
    const cancelled = await tx.order.updateMany({
      where: { id: orderId, status: 'PENDING', paymentStatus: { not: 'PAID' } },
      data: { status: 'CANCELLED' },
    });
    if (cancelled.count !== 1) return false;
    await tx.auditLog.create({
      data: {
        action: 'ORDER_STATUS_CHANGED',
        entityType: 'ORDER',
        entityId: orderId,
        userId: actorUserId,
        changes: JSON.stringify({ from: 'PENDING', to: 'CANCELLED' }),
      },
    });
    return true;
  });
}

/**
 * Take a rider off a leg they accepted but are not carrying out. A pickup goes
 * back to the open list; a return delivery waits for the next rider. They are
 * not offered the leg again and are not paid for it, but a pickup they already
 * finished on the same order stays paid.
 *
 * Refused while they are taking the items to a shop: someone has to hand those
 * over first.
 */
export async function releaseRider({
  orderId,
  riderId,
  actorUserId,
}: {
  orderId: string;
  riderId: string;
  actorUserId: string;
}): Promise<boolean> {
  return prisma.$transaction(async (tx: DatabaseTransaction) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: { status: true, declinedRiderIds: true },
    });
    if (!order || !['RIDER_ASSIGNED', 'OUT_FOR_DELIVERY'].includes(order.status)) return false;

    const released = await tx.order.updateMany({
      where: { id: orderId, riderId, status: order.status },
      data: {
        riderId: null,
        riderAcceptedAt: null,
        riderResponseDueAt: null,
        declinedRiderIds: { set: [...new Set([...order.declinedRiderIds, riderId])] },
        ...(order.status === 'RIDER_ASSIGNED' ? { status: 'PAID_UNASSIGNED' } : {}),
      },
    });
    if (released.count !== 1) return false;

    await tx.commission.deleteMany({ where: { orderId, riderId, walletCreditedAt: null } });
    await tx.auditLog.create({
      data: {
        action: 'RIDER_RELEASED',
        entityType: 'ORDER',
        entityId: orderId,
        userId: actorUserId,
        changes: JSON.stringify({ riderId, from: order.status }),
      },
    });
    return true;
  });
}

/**
 * Give a rider a leg of a paid order.
 *
 * Two ways in, and the difference matters:
 *  - `accepted: true` is a rider claiming a job from the open list. Claiming is
 *    accepting, so they are committed at once.
 *  - otherwise this is an OFFER (an admin picked them, or the system did). The
 *    rider is on the order but has not agreed to it: the order cannot move, no
 *    commission exists and they are not marked busy until they accept. They
 *    have RIDER_RESPONSE_WINDOW_MS to answer before it moves to someone else.
 */
export async function assignRiderToPaidOrder({
  orderId,
  riderId,
  actorUserId,
  onlyIfUnassigned = false,
  accepted = false,
  now = new Date(),
}: {
  orderId: string;
  riderId: string;
  /** null when the system assigns (no person is acting). */
  actorUserId: string | null;
  /**
   * Automatic assignment must never replace a rider a person chose. When set,
   * a return delivery is claimed only while it still has no rider.
   */
  onlyIfUnassigned?: boolean;
  /** The rider is taking the job themselves, so no acceptance is awaited. */
  accepted?: boolean;
  now?: Date;
}) {
  return prisma.$transaction(async (tx: DatabaseTransaction) => {
    const currentOrder = await tx.order.findUnique({
      where: { id: orderId },
      select: {
        status: true,
        paymentStatus: true,
        riderId: true,
        serviceType: true,
        pickupOption: true,
      },
    });

    if (!currentOrder || currentOrder.paymentStatus !== 'PAID') {
      return null;
    }

    // The customer brings and collects a drop-off order themselves. Orders that
    // already have a rider on the pickup (made before drop-off had its own
    // route) are untouched, because they are past these two statuses.
    if (
      isDropoffOrder(currentOrder) &&
      (currentOrder.status === 'PAID_UNASSIGNED' || currentOrder.status === 'OUT_FOR_DELIVERY')
    ) {
      return null;
    }

    const answer = accepted
      ? { riderAcceptedAt: now, riderResponseDueAt: null }
      : {
          riderAcceptedAt: null,
          riderResponseDueAt: new Date(now.getTime() + RIDER_RESPONSE_WINDOW_MS),
        };

    if (currentOrder.status === 'PAID_UNASSIGNED') {
      const assignment = await tx.order.updateMany({
        where: {
          id: orderId,
          riderId: null,
          paymentStatus: 'PAID',
          status: 'PAID_UNASSIGNED',
        },
        data: { riderId, status: 'RIDER_ASSIGNED', ...answer },
      });

      if (assignment.count !== 1) {
        return null;
      }
    } else if (currentOrder.status === 'OUT_FOR_DELIVERY') {
      const assignment = await tx.order.updateMany({
        where: {
          id: orderId,
          paymentStatus: 'PAID',
          status: 'OUT_FOR_DELIVERY',
          ...(onlyIfUnassigned ? { riderId: null } : {}),
        },
        data: { riderId, ...answer },
      });

      if (assignment.count !== 1) {
        return null;
      }

      // An admin replacing a rider who had already accepted: that rider never
      // ran the leg, so they are owed nothing for it. (A rider who ran the
      // pickup was credited when the items reached the shop and is unaffected.)
      if (currentOrder.riderId && currentOrder.riderId !== riderId) {
        await tx.commission.deleteMany({
          where: { orderId, riderId: currentOrder.riderId, walletCreditedAt: null },
        });
      }
    } else {
      return null;
    }

    const assignedOrder = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        customer: { include: { user: { select: { fullName: true, phone: true, email: true } } } },
        rider: { include: { user: { select: { fullName: true, phone: true, email: true } } } },
      },
    });

    if (!assignedOrder) {
      throw new Error('Assigned order could not be loaded');
    }

    if (accepted) {
      await recordRiderAcceptance(tx, { orderId, riderId, actorUserId });
    } else {
      await tx.auditLog.create({
        data: {
          action: 'RIDER_OFFERED_JOB',
          entityType: 'ORDER',
          entityId: orderId,
          userId: actorUserId,
          changes: JSON.stringify({ riderId, dueAt: answer.riderResponseDueAt }),
        },
      });
    }

    return assignedOrder;
  });
}

/**
 * The commitments that start when a rider agrees to a leg: their commission
 * row exists, they are marked busy, and it is on record. Shared by a rider
 * claiming a job and a rider accepting an offer so the two cannot drift.
 */
export async function recordRiderAcceptance(
  tx: DatabaseTransaction,
  {
    orderId,
    riderId,
    actorUserId,
  }: { orderId: string; riderId: string; actorUserId: string | null }
) {
  const commissionKobo = RIDER_COMMISSION_KOBO;
  await tx.commission.upsert({
    where: { orderId_riderId: { orderId, riderId } },
    create: {
      riderId,
      orderId,
      amountKobo: commissionKobo,
      amount: koboToNaira(commissionKobo),
      status: 'PENDING',
    },
    update: {},
  });

  await tx.rider.update({
    where: { id: riderId },
    data: { availabilityStatus: 'WORKING' },
  });

  await tx.auditLog.create({
    data: {
      action: 'RIDER_ASSIGNED',
      entityType: 'ORDER',
      entityId: orderId,
      userId: actorUserId,
      changes: JSON.stringify({ riderId, commissionKobo }),
    },
  });
}

/**
 * Pay a rider for the leg they have just finished.
 *
 * The pickup is paid when the items reach the shop and the return when the
 * order is completed. A rider has one commission row per order, so when the same
 * rider runs both legs the second fee is added to the row the first one made.
 *
 * Call this only after winning the guarded status change that ends the leg:
 * each of those can succeed once per order, which is what stops a leg being
 * paid twice.
 */
async function creditRiderForLeg(
  tx: DatabaseTransaction,
  {
    orderId,
    riderId,
    actorUserId,
  }: { orderId: string; riderId: string; actorUserId: string | null }
) {
  const existing = await tx.commission.findUnique({
    where: { orderId_riderId: { orderId, riderId } },
    select: { amountKobo: true, walletCreditedAt: true },
  });
  // Already credited means this is the same rider's second leg.
  const secondLeg = !!existing?.walletCreditedAt;
  // Prefer the amount recorded at acceptance. A second leg is the flat fee: its
  // row holds the total so far. So is an order assigned outside the normal path.
  const commissionKobo = existing && !secondLeg ? existing.amountKobo : RIDER_COMMISSION_KOBO;

  if (!existing) {
    await tx.commission.create({
      data: {
        orderId,
        riderId,
        amountKobo: commissionKobo,
        amount: koboToNaira(commissionKobo),
        status: 'PENDING',
        walletCreditedAt: new Date(),
      },
    });
  } else if (secondLeg) {
    await tx.commission.update({
      where: { orderId_riderId: { orderId, riderId } },
      data: {
        amountKobo: { increment: commissionKobo },
        amount: { increment: koboToNaira(commissionKobo) },
      },
    });
  } else {
    const claimed = await tx.commission.updateMany({
      where: { orderId, riderId, walletCreditedAt: null },
      data: { walletCreditedAt: new Date() },
    });
    if (claimed.count !== 1) return;
  }

  await tx.rider.update({
    where: { id: riderId },
    data: {
      walletBalanceKobo: { increment: commissionKobo },
      walletBalance: { increment: koboToNaira(commissionKobo) },
    },
  });

  await tx.auditLog.create({
    data: {
      action: 'RIDER_WALLET_CREDITED',
      entityType: 'RIDER',
      entityId: riderId,
      userId: actorUserId,
      changes: JSON.stringify({ orderId, commissionKobo }),
    },
  });
}

export async function transitionPaidOrder({
  orderId,
  currentStatus,
  nextStatus,
  actorUserId,
  partnerId: expectedPartnerId,
}: {
  orderId: string;
  currentStatus: string;
  nextStatus: OrderStatus;
  actorUserId: string;
  /** The shop the caller saw on the order. A handover fails if it has changed. */
  partnerId?: string | null;
}) {
  assertOrderTransition(currentStatus, nextStatus);

  // Set inside the transaction, fired after it commits: mail must never be
  // able to abort a status change, and must never announce a routing that
  // rolled back.
  let notifyPartnerOfRouting: string | null = null;
  let noPartnerAtPickup = false;

  const transitioned = await prisma.$transaction(async (tx: DatabaseTransaction) => {
    // The rider requirement applies to laundry fulfilment only: on-site
    // services (fumigation, cleaning) are completed by a visiting team and
    // never have a rider. Guard the service-type/status pairing here too, so
    // a laundry order can never skip into the on-site track (or vice versa)
    // regardless of what the caller validated.
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: {
        serviceType: true,
        riderId: true,
        pickupOption: true,
        partnerId: true,
        partnerAcceptedAt: true,
      },
    });
    const isLaundry = order?.serviceType === 'LAUNDRY';
    const isDropoff = !!order && isDropoffOrder(order);

    // Straight from payment to cleaning is the shop receiving a drop-off. For
    // anything else it would skip the pickup, so refuse it here regardless of
    // what the caller checked.
    if (currentStatus === 'PAID_UNASSIGNED' && nextStatus === 'IN_CLEANING' && !isDropoff) {
      throw new Error('Only drop-off orders can go straight to cleaning');
    }

    if (isLaundry && (ON_SITE_STATUSES as readonly string[]).includes(nextStatus)) {
      throw new Error(`Laundry orders cannot transition to ${nextStatus}`);
    }
    if (!isLaundry && (LAUNDRY_FULFILMENT_STATUSES as readonly string[]).includes(nextStatus)) {
      throw new Error(`On-site service orders cannot transition to ${nextStatus}`);
    }

    // Laundry pickup and return delivery legs require an assigned rider;
    // IN_CLEANING -> OUT_FOR_DELIVERY is partner-handled and requires no rider.
    // A drop-off order has no rider at all: the shop receives the items and
    // hands them back, so those two steps need a shop instead.
    // Cancelling needs neither: it is often because nobody was found.
    const cancelling = nextStatus === 'CANCELLED';
    const dropoffShopStep =
      !cancelling &&
      isDropoff &&
      (currentStatus === 'PAID_UNASSIGNED' || currentStatus === 'OUT_FOR_DELIVERY');
    const requiresRider =
      isLaundry && !cancelling && currentStatus !== 'IN_CLEANING' && !dropoffShopStep;
    const enteringCleaning = nextStatus === 'IN_CLEANING';
    const shopId = (expectedPartnerId === undefined ? order?.partnerId : expectedPartnerId) ?? null;

    const transition = await tx.order.updateMany({
      where: {
        id: orderId,
        status: currentStatus,
        paymentStatus: 'PAID',
        // A rider who was merely offered the leg has not agreed to it, and an
        // order must not move on their say-so or an admin's until they have.
        ...(requiresRider ? { riderId: { not: null }, riderAcceptedAt: { not: null } } : {}),
        // The shop is who receives and hands back a drop-off, so one must hold it.
        ...(dropoffShopStep ? { partnerId: { not: null } } : {}),
        // Recorded against the shop that has the items, never one the order was
        // re-routed to a moment ago.
        ...(enteringCleaning && shopId ? { partnerId: shopId } : {}),
      },
      data: {
        status: nextStatus,
        // Entering IN_CLEANING ends the pickup leg. The order is unassigned
        // while it is cleaned, and the return trip is offered afresh: whoever
        // takes it has to accept it, and riders who declined the pickup get a
        // clean slate.
        ...(enteringCleaning
          ? {
              riderId: null,
              riderAcceptedAt: null,
              riderResponseDueAt: null,
              declinedRiderIds: { set: [] },
            }
          : {}),
        // Taking the items in is accepting the order. Left unanswered, the
        // response window would lapse and hand the order to another shop while
        // the clothes sat in this one.
        ...(enteringCleaning && shopId
          ? {
              partnerAcceptedAt: order?.partnerAcceptedAt ?? new Date(),
              partnerRejectedAt: null,
              partnerRejectReason: null,
              partnerResponseDueAt: null,
            }
          : {}),
      },
    });

    if (transition.count !== 1) {
      return null;
    }

    // The pickup rider has done their job once the items reach the shop. Pay
    // them now: the return trip may well be someone else's, and they must not
    // lose their fee for that.
    if (isLaundry && nextStatus === 'IN_CLEANING' && order?.riderId) {
      await creditRiderForLeg(tx, { orderId, riderId: order.riderId, actorUserId });
    }

    await tx.auditLog.create({
      data: {
        action: 'ORDER_STATUS_CHANGED',
        entityType: 'ORDER',
        entityId: orderId,
        userId: actorUserId,
        changes: JSON.stringify({ from: currentStatus, to: nextStatus }),
      },
    });

    // Pickup is the trigger for partner auto-routing: the rider has the
    // clothes, so the system immediately routes them to an available shop
    // instead of waiting for an admin.
    if (nextStatus === 'PICKED_UP') {
      const partner = await findNextPartner({ db: tx });
      if (partner) {
        // Routing rules (fresh deadline, cleared answer, exclusion list) live
        // in one place so decline and the expiry sweep behave identically.
        const routed = await offerOrderToPartner({
          orderId,
          partnerId: partner.id,
          db: tx,
        });
        if (routed) {
          await tx.auditLog.create({
            data: {
              action: 'PARTNER_AUTO_ASSIGNED',
              entityType: 'ORDER',
              entityId: orderId,
              userId: actorUserId,
              changes: JSON.stringify({
                partnerId: partner.id,
                strategy: 'fewest-active-orders',
              }),
            },
          });
          // Tell the shop, otherwise a routed order can sit unseen until the
          // response window lapses.
          notifyPartnerOfRouting = partner.id;
        }
      }
      // Nobody to offer it to: the order would otherwise sit with the rider and
      // no shop, unseen. Told to the admins once the pickup has committed.
      if (!notifyPartnerOfRouting) noPartnerAtPickup = true;
    }

    // COMPLETED is terminal in the state machine, so the guarded updateMany
    // above can only succeed once per order. Crediting here is therefore
    // idempotent by construction — a replayed or racing transition finds the
    // order already COMPLETED, gets count 0, and returns before this block.
    if (nextStatus === 'COMPLETED') {
      const completedOrder = await tx.order.findUnique({
        where: { id: orderId },
        select: { riderId: true, partnerId: true, totalKobo: true, totalAmount: true },
      });

      const riderId = completedOrder?.riderId;
      if (riderId) {
        await creditRiderForLeg(tx, { orderId, riderId, actorUserId });
      }

      // Partner payout ledger: the earning exists from completion, but stays
      // PENDING until a successful Paystack transfer is recorded.
      const partnerId = completedOrder?.partnerId;
      if (partnerId) {
        const payoutKobo = partnerPayoutFromOrder(
          completedOrder?.totalKobo ?? 0,
          completedOrder?.totalAmount ?? 0
        );
        await tx.commission.upsert({
          where: { orderId_partnerId: { orderId, partnerId } },
          update: {},
          create: {
            orderId,
            partnerId,
            amountKobo: payoutKobo,
            amount: koboToNaira(payoutKobo),
            status: 'PENDING',
          },
        });
        await tx.auditLog.create({
          data: {
            action: 'PARTNER_PAYOUT_RECORDED',
            entityType: 'PARTNER',
            entityId: partnerId,
            userId: actorUserId,
            changes: JSON.stringify({ orderId, payoutKobo }),
          },
        });
      }
    }

    return tx.order.findUnique({ where: { id: orderId } });
  });

  if (transitioned && noPartnerAtPickup) {
    void raiseAdminAttention(orderId, 'NO_PARTNER_AVAILABLE');
  }

  if (notifyPartnerOfRouting) {
    // Best effort. A failed email must not fail the pickup that triggered it.
    void sendPartnerNewOrderNotice(orderId).catch((error) =>
      logger.warn('partner_notice_failed', {
        orderId,
        error: error instanceof Error ? error.message : 'unknown',
      })
    );
  }

  return transitioned;
}
