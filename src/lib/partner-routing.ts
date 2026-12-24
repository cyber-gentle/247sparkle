import type { Prisma, PrismaClient } from '@prisma/client';
import prisma from '@/lib/db';
import { PARTNER_RESPONSE_WINDOW_MS } from '@/lib/order-state';

/**
 * Routing an order to a shop, and taking it away again.
 *
 * Three paths hand an order to a partner and all three share the same rules:
 * pickup auto-routes, a partner declining, and the response-window sweep
 * re-routing an order nobody answered. Keeping them together means the
 * "never offer it back to the same shop" rule cannot drift between them.
 */

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Orders a partner is still on the hook for. An unanswered routed order counts:
 * it is sitting in their queue waiting for a decision.
 */
// PAID_UNASSIGNED with a shop on it is a drop-off order waiting for the shop's
// answer or for the customer to bring the items.
export const PARTNER_OPEN_STATUSES = ['PAID_UNASSIGNED', 'PICKED_UP', 'IN_CLEANING'] as const;

/**
 * Orders that can still be offered to a different shop. Once an order is in
 * cleaning a shop physically has the items, so only an admin may move it.
 */
export const PARTNER_REROUTABLE_STATUSES = ['PAID_UNASSIGNED', 'PICKED_UP'] as const;

interface NextPartnerOptions {
  /** Shops to skip — everyone who already declined or timed out. */
  excludeIds?: string[];
  /** Passed by the caller when the partner rows are already in reach. */
  db?: Db;
}

/**
 * Pick the least-busy approved shop that still has room, skipping anyone the
 * order has already passed through. Returns null when nobody is left, which
 * leaves the order unassigned for an admin instead of losing it.
 */
export async function findNextPartner({
  excludeIds = [],
  db = prisma,
}: NextPartnerOptions = {}): Promise<{ id: string; businessName: string } | null> {
  const candidates = await db.partner.findMany({
    where: {
      approvalStatus: 'APPROVED',
      workloadStatus: 'AVAILABLE',
      ...(excludeIds.length > 0 ? { id: { notIn: excludeIds } } : {}),
    },
    select: {
      id: true,
      businessName: true,
      _count: {
        select: {
          assignedOrders: { where: { status: { in: [...PARTNER_OPEN_STATUSES] } } },
        },
      },
    },
    orderBy: { id: 'asc' },
  });
  if (candidates.length === 0) return null;

  // Fewest open orders wins; the id tiebreak keeps assignment deterministic so
  // two orders routed in the same tick do not both land on one shop.
  const best = candidates.reduce((winner, candidate) =>
    candidate._count.assignedOrders < winner._count.assignedOrders ? candidate : winner
  );
  return { id: best.id, businessName: best.businessName };
}

/** How long a shop that let an offer lapse is left alone before it is asked again. */
export const LAPSED_SHOP_RETRY_MS = 6 * 60 * 60 * 1000;

interface OrderPartnerOptions {
  orderId: string;
  declinedPartnerIds: string[];
  now?: Date;
}

/**
 * Pick a shop for an order that has none.
 *
 * Shops that have not had the order come first. When there are none left, a
 * shop that only missed its offer is asked again: it may have been closed for
 * the night, and ruling it out for good would leave a paid order waiting
 * forever. A shop that said no, or that an admin moved the order away from, is
 * never asked again.
 *
 * `declinedPartnerIds` does not say why a shop is on it, so the reason comes
 * from the audit log.
 */
export async function findPartnerForOrder({
  orderId,
  declinedPartnerIds,
  now = new Date(),
}: OrderPartnerOptions): Promise<{ id: string; businessName: string } | null> {
  const events = await prisma.auditLog.findMany({
    where: {
      entityType: 'ORDER',
      entityId: orderId,
      action: {
        in: ['PARTNER_RESPONSE_EXPIRED', 'PARTNER_DECLINED_ORDER', 'PARTNER_ASSIGNED'],
      },
    },
    select: { action: true, changes: true, createdAt: true },
  });

  const ruledOut = new Set<string>();
  const resting = new Set<string>();
  for (const event of events) {
    const { partnerId, previousPartnerId } = parseChanges(event.changes);
    if (event.action === 'PARTNER_DECLINED_ORDER') {
      if (partnerId) ruledOut.add(partnerId);
    } else if (!previousPartnerId) {
      continue;
    } else if (event.action === 'PARTNER_ASSIGNED') {
      ruledOut.add(previousPartnerId);
    } else if (now.getTime() - event.createdAt.getTime() < LAPSED_SHOP_RETRY_MS) {
      resting.add(previousPartnerId);
    }
  }

  const untried = await findNextPartner({
    excludeIds: [...new Set([...declinedPartnerIds, ...ruledOut])],
  });
  return untried ?? findNextPartner({ excludeIds: [...new Set([...ruledOut, ...resting])] });
}

function parseChanges(changes: string | null): {
  partnerId?: string | null;
  previousPartnerId?: string | null;
} {
  try {
    return JSON.parse(changes ?? '{}') ?? {};
  } catch {
    return {};
  }
}

interface OfferOptions {
  orderId: string;
  /** The shop being offered the order. */
  partnerId: string;
  /** The shop that just gave it up, recorded so it is not offered back. */
  previousPartnerId?: string | null;
  db?: Db;
  now?: Date;
}

/**
 * Stamp an order as waiting on a shop, with a fresh response deadline.
 * Returns false when the order moved on in the meantime (someone else changed
 * it), which callers should treat as "do nothing further".
 */
export async function offerOrderToPartner({
  orderId,
  partnerId,
  previousPartnerId = null,
  db = prisma,
  now = new Date(),
}: OfferOptions): Promise<boolean> {
  const order = await db.order.findUnique({
    where: { id: orderId },
    select: { declinedPartnerIds: true },
  });
  if (!order) return false;

  const declined = new Set(order.declinedPartnerIds);
  if (previousPartnerId) declined.add(previousPartnerId);
  // The new shop must not also be sitting in the declined list, otherwise a
  // stale id would silently exclude them later.
  declined.delete(partnerId);

  const updated = await db.order.updateMany({
    where: {
      id: orderId,
      partnerId: previousPartnerId,
      // It may have been cancelled or handed over since the caller looked.
      status: { in: [...PARTNER_REROUTABLE_STATUSES] },
    },
    data: {
      partnerId,
      partnerAcceptedAt: null,
      partnerRejectedAt: null,
      partnerRejectReason: null,
      partnerResponseDueAt: new Date(now.getTime() + PARTNER_RESPONSE_WINDOW_MS),
      declinedPartnerIds: { set: [...declined] },
    },
  });
  return updated.count === 1;
}
