import { randomUUID } from 'node:crypto';
import prisma from '@/lib/db';

/**
 * Payment attempts.
 *
 * An order holds one Paystack reference at a time. When an attempt is over
 * without being paid, a retry replaces it, and the replaced reference is kept
 * in the audit log. That record matters: a customer can still finish paying in
 * an old checkout tab, and that money has to find its way back to the order.
 */
const REPLACED_ACTION = 'PAYMENT_REFERENCE_REPLACED';
const REFERENCE_PATTERN = /^sparkle_[0-9a-f]{32}$/;

export function newPaymentReference(): string {
  return `sparkle_${randomUUID().replace(/-/g, '')}`;
}

/**
 * Give an unpaid order a fresh reference, but only if it still holds
 * `previousReference`. Returns null when another request got there first, so
 * two clicks can never open two checkouts.
 */
export async function claimPaymentReference({
  orderId,
  previousReference,
  actorUserId,
}: {
  orderId: string;
  previousReference: string | null;
  actorUserId: string;
}): Promise<string | null> {
  const reference = newPaymentReference();

  return prisma.$transaction(async (tx) => {
    const claimed = await tx.order.updateMany({
      where: { id: orderId, paystackReference: previousReference, paymentStatus: 'UNPAID' },
      data: { paystackReference: reference, paystackCheckoutUrl: null },
    });
    if (claimed.count !== 1) return null;

    if (previousReference) {
      await tx.auditLog.create({
        data: {
          action: REPLACED_ACTION,
          entityType: 'ORDER',
          entityId: orderId,
          userId: actorUserId,
          changes: JSON.stringify({ previousReference, reference }),
        },
      });
    }
    return reference;
  });
}

/** The order a payment reference belongs to, including references since replaced. */
export async function findOrderIdForPaymentReference(reference: string): Promise<string | null> {
  const current = await prisma.order.findUnique({
    where: { paystackReference: reference },
    select: { id: true },
  });
  if (current) return current.id;

  // Only references we minted can be in the log, so anything else skips it.
  if (!REFERENCE_PATTERN.test(reference)) return null;
  const replaced = await prisma.auditLog.findFirst({
    where: { action: REPLACED_ACTION, entityType: 'ORDER', changes: { contains: reference } },
    select: { entityId: true },
  });
  return replaced?.entityId ?? null;
}
