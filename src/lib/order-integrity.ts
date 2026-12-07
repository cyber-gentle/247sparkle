import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import prisma from '@/lib/db';
import { koboToNaira } from '@/lib/money';
import {
  assertOrderTransition,
  LAUNDRY_FULFILMENT_STATUSES,
  ON_SITE_STATUSES,
  type OrderStatus,
} from '@/lib/order-state';
import { partnerPayoutFromOrder } from '@/lib/commission-rates';
import { RIDER_COMMISSION_KOBO } from '@/lib/commission-rates';
import { PARTNER_RESPONSE_WINDOW_MS } from '@/lib/order-state';
import { logger } from '@/lib/logger';
import { findNextPartner, offerOrderToPartner } from '@/lib/partner-routing';
import { sendPartnerNewOrderNotice } from '@/lib/partner-order-notifications';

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

      await tx.order.updateMany({
        where: { id: order.id, paymentStatus: { not: 'PAID' } },
        data: {
          paymentStatus: 'PAID',
          status: 'PAID_UNASSIGNED',
          paymentConfirmedAt: new Date(),
        },
      });

      await tx.auditLog.create({
        data: {
          action: 'PAYMENT_CONFIRMED',
          entityType: 'ORDER',
          entityId: order.id,
          changes: JSON.stringify({ reference: input.reference, amountKobo: input.amountKobo }),
        },
      });

      return {
        alreadyProcessed: false,
        order: await tx.order.findUnique({
          where: { id: order.id },
          include: { items: true, customer: true },
        }),
      };
    });

    return { ok: true, ...outcome };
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

export async function assignRiderToPaidOrder({
  orderId,
  riderId,
  actorUserId,
}: {
  orderId: string;
  riderId: string;
  actorUserId: string;
}) {
  return prisma.$transaction(async (tx: DatabaseTransaction) => {
    const currentOrder = await tx.order.findUnique({
      where: { id: orderId },
      select: { status: true, paymentStatus: true, riderId: true },
    });

    if (!currentOrder || currentOrder.paymentStatus !== 'PAID') {
      return null;
    }

    if (currentOrder.status === 'PAID_UNASSIGNED') {
      const assignment = await tx.order.updateMany({
        where: {
          id: orderId,
          riderId: null,
          paymentStatus: 'PAID',
          status: 'PAID_UNASSIGNED',
        },
        data: { riderId, status: 'RIDER_ASSIGNED' },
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
        },
        data: { riderId },
      });

      if (assignment.count !== 1) {
        return null;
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

    return assignedOrder;
  });
}

// Active partner-side statuses: the order is at (or heading to) the shop.
const PARTNER_ACTIVE_STATUSES = ['PICKED_UP', 'IN_CLEANING'] as const;

/**
 * Pick the partner an order should auto-route to on pickup: an APPROVED
 * partner whose workload toggle is AVAILABLE, with the fewest orders
 * currently at their shop. Ties break deterministically by id so repeated
 * runs don't flip-flop.
 *
 * Returns null when no partner is available — the caller treats that as
 * "leave it for manual routing", never as an error.
 */
async function findAvailablePartner(tx: DatabaseTransaction) {
  const candidates = await tx.partner.findMany({
    where: { approvalStatus: 'APPROVED', workloadStatus: 'AVAILABLE' },
    select: {
      id: true,
      _count: {
        select: { assignedOrders: { where: { status: { in: [...PARTNER_ACTIVE_STATUSES] } } } },
      },
    },
    orderBy: { id: 'asc' },
  });
  if (candidates.length === 0) return null;

  return candidates.reduce((best, candidate) =>
    candidate._count.assignedOrders < best._count.assignedOrders ? candidate : best
  );
}

export async function transitionPaidOrder({
  orderId,
  currentStatus,
  nextStatus,
  actorUserId,
}: {
  orderId: string;
  currentStatus: string;
  nextStatus: OrderStatus;
  actorUserId: string;
}) {
  assertOrderTransition(currentStatus, nextStatus);

  // Set inside the transaction, fired after it commits: mail must never be
  // able to abort a status change, and must never announce a routing that
  // rolled back.
  let notifyPartnerOfRouting: string | null = null;

  const transitioned = await prisma.$transaction(async (tx: DatabaseTransaction) => {
    // The rider requirement applies to laundry fulfilment only: on-site
    // services (fumigation, cleaning) are completed by a visiting team and
    // never have a rider. Guard the service-type/status pairing here too, so
    // a laundry order can never skip into the on-site track (or vice versa)
    // regardless of what the caller validated.
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: { serviceType: true },
    });
    const isLaundry = order?.serviceType === 'LAUNDRY';

    if (isLaundry && (ON_SITE_STATUSES as readonly string[]).includes(nextStatus)) {
      throw new Error(`Laundry orders cannot transition to ${nextStatus}`);
    }
    if (!isLaundry && (LAUNDRY_FULFILMENT_STATUSES as readonly string[]).includes(nextStatus)) {
      throw new Error(`On-site service orders cannot transition to ${nextStatus}`);
    }

    // Laundry pickup and return delivery legs require an assigned rider;
    // IN_CLEANING -> OUT_FOR_DELIVERY is partner-handled and requires no rider.
    const requiresRider = isLaundry && currentStatus !== 'IN_CLEANING';

    const transition = await tx.order.updateMany({
      where: {
        id: orderId,
        status: currentStatus,
        paymentStatus: 'PAID',
        ...(requiresRider ? { riderId: { not: null } } : {}),
      },
      data: {
        status: nextStatus,
        // Clear riderId when entering IN_CLEANING so the order is unassigned while
        // in cleaning, and available for admin to assign any rider for return delivery.
        ...(nextStatus === 'IN_CLEANING' ? { riderId: null } : {}),
      },
    });

    if (transition.count !== 1) {
      return null;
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
        // Prefer the commission recorded at assignment; fall back to the
        // flat rider commission if the row is missing (e.g. an order
        // assigned outside assignRiderToPaidOrder).
        const commission = await tx.commission.findUnique({
          where: { orderId_riderId: { orderId, riderId } },
          select: { amountKobo: true },
        });
        const commissionKobo = commission?.amountKobo ?? RIDER_COMMISSION_KOBO;

        if (!commission) {
          await tx.commission.create({
            data: {
              orderId,
              riderId,
              amountKobo: commissionKobo,
              amount: koboToNaira(commissionKobo),
              status: 'PENDING',
            },
          });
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
