import prisma from '@/lib/db';
import { partnerPayoutFromOrder } from '@/lib/commission-rates';
import { createTransferRecipient, initiateTransfer, verifyTransfer } from '@/lib/paystack';

/**
 * Partner payouts.
 *
 * A partner is paid for a delivered order by a Paystack transfer. The
 * Commission row (with partnerId set) is the payout ledger: it exists in
 * PENDING as soon as the order is completed, and only becomes PAID when
 * Paystack reports the transfer as successful. Nothing else may mark it paid —
 * a PENDING row means the partner has not been paid.
 *
 * Idempotency is enforced by `payoutReference` (unique at Paystack too) and by
 * the [orderId, partnerId] unique constraint, so a retried request cannot send
 * money twice.
 */

export class PayoutError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * Ensure a PENDING payout record exists for a completed order. Safe to call
 * repeatedly; does nothing for orders that are not completed or not routed to
 * a partner.
 */
export async function ensurePartnerPayoutRecord(orderId: string, actorUserId?: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      status: true,
      partnerId: true,
      totalAmount: true,
      totalKobo: true,
    },
  });

  if (!order || order.status !== 'COMPLETED' || !order.partnerId) return null;

  const amountKobo = partnerPayoutFromOrder(order.totalKobo, order.totalAmount);

  const existing = await prisma.commission.findUnique({
    where: { orderId_partnerId: { orderId: order.id, partnerId: order.partnerId } },
  });
  if (existing) return existing;

  try {
    const created = await prisma.commission.create({
      data: {
        orderId: order.id,
        partnerId: order.partnerId,
        amountKobo,
        amount: amountKobo / 100,
        status: 'PENDING',
      },
    });
    await prisma.auditLog.create({
      data: {
        action: 'PARTNER_PAYOUT_RECORDED',
        entityType: 'PARTNER',
        entityId: order.partnerId,
        userId: actorUserId ?? null,
        changes: JSON.stringify({ orderId: order.id, amountKobo }),
      },
    });
    return created;
  } catch {
    // A concurrent completion created the row first — use theirs.
    return prisma.commission.findUnique({
      where: { orderId_partnerId: { orderId: order.id, partnerId: order.partnerId } },
    });
  }
}

/**
 * Start (or resume) the Paystack transfer that pays a partner for one order.
 *
 * - Orders must be COMPLETED and routed to the partner.
 * - The partner must have verified bank details on file.
 * - If a transfer was already attempted with a stored reference, it is verified
 *   instead of sending a second transfer.
 * - PENDING → stays PENDING until Paystack confirms success.
 */
export async function initiatePartnerPayout(orderId: string, actorUserId?: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      status: true,
      partnerId: true,
      totalAmount: true,
      totalKobo: true,
      partner: {
        select: {
          id: true,
          bankName: true,
          bankCode: true,
          accountNumber: true,
          accountName: true,
          approvalStatus: true,
        },
      },
    },
  });

  if (!order || !order.partnerId || !order.partner) {
    throw new PayoutError('Order is not assigned to a partner', 404);
  }
  if (order.status !== 'COMPLETED') {
    throw new PayoutError('Only delivered orders can be paid out', 409);
  }

  const partner = order.partner;
  if (!partner.bankCode || !partner.accountNumber || !partner.accountName || !partner.bankName) {
    throw new PayoutError('Partner has no complete bank details on file', 409);
  }

  const amountKobo = partnerPayoutFromOrder(order.totalKobo, order.totalAmount);
  const record = await ensurePartnerPayoutRecord(orderId, actorUserId);
  if (!record) throw new PayoutError('Could not create payout record', 500);

  if (record.status === 'PAID') {
    return { state: 'already-paid' as const, record };
  }

  // A previous attempt exists with a Paystack reference: ask Paystack what
  // happened rather than sending again.
  if (record.payoutReference) {
    const verified = await verifyTransfer(record.payoutReference);
    if (verified.data.status === 'success') {
      return { state: 'paid' as const, record: await markPayoutPaid(record.id, verified.data) };
    }
    if (verified.data.status === 'pending' || verified.data.status === 'otp') {
      return { state: 'processing' as const, record };
    }
    // Failed / reversed / blocked — allow a fresh attempt with a new reference.
    await prisma.commission.update({
      where: { id: record.id },
      data: {
        payoutFailureReason: verified.data.status,
        payoutReference: null,
      },
    });
  }

  const recipient = await createTransferRecipient({
    accountNumber: partner.accountNumber,
    bankCode: partner.bankCode,
    accountName: partner.accountName,
  });

  const reference = `partner-payout-${orderId}-${Date.now()}`;

  // Reserve the reference first so a crash between Paystack and our DB does not
  // invite a second transfer with a different reference.
  await prisma.commission.update({
    where: { id: record.id },
    data: {
      payoutReference: reference,
      payoutRecipientCode: recipient.data.recipient_code,
      payoutFailureReason: null,
    },
  });

  try {
    const transfer = await initiateTransfer({
      amountKobo,
      recipientCode: recipient.data.recipient_code,
      reference,
      reason: `247Sparkle partner payout for order ${orderId}`,
    });

    const updated = await prisma.commission.update({
      where: { id: record.id },
      data: { payoutTransferCode: transfer.data.transfer_code },
    });

    if (transfer.data.status === 'success') {
      return { state: 'paid' as const, record: await markPayoutPaid(updated.id, transfer.data) };
    }
    return { state: 'processing' as const, record: updated };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Transfer failed';
    await prisma.commission.update({
      where: { id: record.id },
      data: { payoutFailureReason: message.slice(0, 250) },
    });
    throw new PayoutError(message, 502);
  }
}

/** Flip a payout record to PAID. Only a successful transfer may do this. */
export async function markPayoutPaid(
  commissionId: string,
  transfer: { transfer_code?: string; reference?: string }
) {
  return prisma.commission.update({
    where: { id: commissionId },
    data: {
      status: 'PAID',
      paidAt: new Date(),
      payoutFailureReason: null,
      ...(transfer.transfer_code ? { payoutTransferCode: transfer.transfer_code } : {}),
      ...(transfer.reference ? { payoutReference: transfer.reference } : {}),
    },
  });
}

/**
 * Reconcile one payout record against Paystack. Used by the webhook and by an
 * admin retry action; never marks anything paid on an ambiguous response.
 */
export async function reconcilePartnerPayout(orderId: string) {
  const record = await prisma.commission.findFirst({
    where: { orderId, partnerId: { not: null } },
  });
  if (!record) throw new PayoutError('No payout record for this order', 404);
  if (record.status === 'PAID') return record;
  if (!record.payoutReference) return record;

  const verified = await verifyTransfer(record.payoutReference);
  if (verified.data.status === 'success') {
    return markPayoutPaid(record.id, verified.data);
  }
  if (verified.data.status === 'failed' || verified.data.status === 'reversed') {
    return prisma.commission.update({
      where: { id: record.id },
      data: {
        payoutFailureReason: verified.data.status,
        payoutReference: null,
      },
    });
  }
  return record;
}
