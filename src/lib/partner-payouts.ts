import prisma from '@/lib/db';
import { partnerPayoutFromOrder } from '@/lib/commission-rates';
import { createTransferRecipient, initiateTransfer, verifyTransfer } from '@/lib/paystack';
import {
  sendBatchPayoutReceipt,
  sendPayoutFailureNotice,
  sendSinglePayoutReceipt,
} from '@/lib/payout-notifications';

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
      const paidRecord = await markPayoutPaid(record.id, verified.data);
      void sendSinglePayoutReceipt(orderId);
      return { state: 'paid' as const, record: paidRecord };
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
      const paidRecord = await markPayoutPaid(updated.id, transfer.data);
      void sendSinglePayoutReceipt(orderId);
      return { state: 'paid' as const, record: paidRecord };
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

// ============= END-OF-DAY BATCH PAYOUTS =============
//
// Rather than one Paystack transfer per order, each partner is paid once for
// the business day: every completed, still-unpaid order up to the end of the
// day is grouped into a single PartnerPayoutBatch and settled with one
// transfer. The per-partner-per-day unique constraint makes the cron
// idempotent, and a batch that already has a Paystack reference is verified
// instead of re-sent.

/** UTC midnight for the given instant — the payout business day boundary. */
export function businessDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/**
 * Start of the day after `day` (UTC). Everything completed strictly before
 * this instant belongs to `day` or earlier.
 */
export function nextDayStart(day: Date): Date {
  const start = businessDay(day);
  return new Date(start.getTime() + 24 * 60 * 60 * 1000);
}

export type BatchRunResult = {
  created: number;
  paid: number;
  processing: number;
  skipped: number;
  failed: number;
};

/**
 * Group one partner's unpaid completed orders into a batch for `day`.
 * Returns the batch, creating it if needed. Orders already attached to an
 * earlier batch are excluded, so a day's batch only ever covers that day.
 */
export async function buildPartnerBatch(partnerId: string, day: Date, actorUserId?: string | null) {
  const batchDate = businessDay(day);

  const existing = await prisma.partnerPayoutBatch.findUnique({
    where: { partnerId_batchDate: { partnerId, batchDate } },
    include: { commissions: true },
  });
  if (existing) return existing;

  // Completed orders for this partner that have no batch yet, whose completion
  // date is on or before the end of the day being settled. A late completion
  // rolls into the next day's batch rather than being paid early, and an order
  // stranded by a missed run is still in range the next day.
  const dayEnd = nextDayStart(batchDate);
  const pending = await prisma.commission.findMany({
    where: {
      partnerId,
      status: 'PENDING',
      batchId: null,
      order: { status: 'COMPLETED', updatedAt: { lt: dayEnd } },
    },
    include: { order: { select: { updatedAt: true } } },
  });

  if (pending.length === 0) return null;

  const amountKobo = pending.reduce((sum, c) => sum + c.amountKobo, 0);

  const batch = await prisma.partnerPayoutBatch.create({
    data: {
      partnerId,
      batchDate,
      amountKobo,
      orderCount: pending.length,
      status: 'PENDING',
    },
  });

  await prisma.commission.updateMany({
    where: { id: { in: pending.map((c) => c.id) } },
    data: { batchId: batch.id },
  });

  await prisma.auditLog.create({
    data: {
      action: 'PARTNER_BATCH_BUILT',
      entityType: 'PARTNER',
      entityId: partnerId,
      userId: actorUserId ?? null,
      changes: JSON.stringify({
        batchId: batch.id,
        batchDate: batchDate.toISOString().slice(0, 10),
        amountKobo,
        orderCount: pending.length,
      }),
    },
  });

  return batch;
}

/**
 * Send the Paystack transfer for a built batch and settle its commission rows.
 * Money only moves once: a batch with a reference is verified, never re-sent.
 */
export async function sendPartnerBatch(batchId: string, actorUserId?: string | null) {
  const batch = await prisma.partnerPayoutBatch.findUnique({
    where: { id: batchId },
    include: {
      partner: {
        select: {
          bankName: true,
          bankCode: true,
          accountNumber: true,
          accountName: true,
        },
      },
    },
  });
  if (!batch) throw new PayoutError('Batch not found', 404);
  if (batch.status === 'PAID') return { state: 'already-paid' as const, batch };

  const bank = batch.partner;
  if (!bank.bankCode || !bank.accountNumber || !bank.accountName) {
    throw new PayoutError('Partner has no complete bank details on file', 409);
  }

  if (batch.reference) {
    const verified = await verifyTransfer(batch.reference);
    if (verified.data.status === 'success') {
      const settled = await settlePartnerBatch(batch.id, verified.data, actorUserId);
      void sendBatchPayoutReceipt(batch.id);
      return { state: 'paid' as const, batch: settled };
    }
    if (verified.data.status === 'pending' || verified.data.status === 'otp') {
      return { state: 'processing' as const, batch };
    }
    await prisma.partnerPayoutBatch.update({
      where: { id: batch.id },
      data: { failureReason: verified.data.status, reference: null },
    });
  }

  const recipient = await createTransferRecipient({
    accountNumber: bank.accountNumber,
    bankCode: bank.bankCode,
    accountName: bank.accountName,
  });

  const reference = `partner-batch-${batch.partnerId}-${batch.batchDate
    .toISOString()
    .slice(0, 10)}-${Date.now()}`;

  await prisma.partnerPayoutBatch.update({
    where: { id: batch.id },
    data: {
      status: 'PROCESSING',
      reference,
      recipientCode: recipient.data.recipient_code,
      failureReason: null,
    },
  });

  try {
    const transfer = await initiateTransfer({
      amountKobo: batch.amountKobo,
      recipientCode: recipient.data.recipient_code,
      reference,
      reason: `247Sparkle partner payout ${batch.batchDate.toISOString().slice(0, 10)}`,
    });

    await prisma.partnerPayoutBatch.update({
      where: { id: batch.id },
      data: { transferCode: transfer.data.transfer_code },
    });

    if (transfer.data.status === 'success') {
      const settled = await settlePartnerBatch(batch.id, transfer.data, actorUserId);
      void sendBatchPayoutReceipt(batch.id);
      return { state: 'paid' as const, batch: settled };
    }
    return { state: 'processing' as const, batch };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Transfer failed';
    await prisma.partnerPayoutBatch.update({
      where: { id: batch.id },
      data: { status: 'FAILED', failureReason: message.slice(0, 250) },
    });
    void sendPayoutFailureNotice(batch.id, message);
    throw new PayoutError(message, 502);
  }
}

/**
 * Mark a batch PAID together with every order payout it covers. Runs in one
 * transaction so the partner's earnings page can never show a paid batch with
 * unpaid orders (or vice versa).
 */
export async function settlePartnerBatch(
  batchId: string,
  transfer: { transfer_code?: string; reference?: string },
  actorUserId?: string | null
) {
  return prisma.$transaction(async (tx) => {
    const guard = await tx.partnerPayoutBatch.updateMany({
      where: { id: batchId, status: { not: 'PAID' } },
      data: {
        status: 'PAID',
        paidAt: new Date(),
        failureReason: null,
        ...(transfer.transfer_code ? { transferCode: transfer.transfer_code } : {}),
        ...(transfer.reference ? { reference: transfer.reference } : {}),
      },
    });

    if (guard.count === 0) {
      return tx.partnerPayoutBatch.findUniqueOrThrow({ where: { id: batchId } });
    }

    await tx.commission.updateMany({
      where: { batchId },
      data: {
        status: 'PAID',
        paidAt: new Date(),
        payoutFailureReason: null,
        ...(transfer.transfer_code ? { payoutTransferCode: transfer.transfer_code } : {}),
        ...(transfer.reference ? { payoutReference: transfer.reference } : {}),
      },
    });

    const settled = await tx.partnerPayoutBatch.findUniqueOrThrow({ where: { id: batchId } });
    await tx.auditLog.create({
      data: {
        action: 'PARTNER_BATCH_PAID',
        entityType: 'PARTNER',
        entityId: settled.partnerId,
        // Who actually released the money. Null when the cron run did it.
        userId: actorUserId ?? null,
        changes: JSON.stringify({
          batchId,
          amountKobo: settled.amountKobo,
          orderCount: settled.orderCount,
          reference: settled.reference,
        }),
      },
    });
    return settled;
  });
}

/**
 * End-of-day run: build a batch for every partner with unpaid completed
 * orders and send each one. Failures are recorded per partner and never stop
 * the others.
 */
export async function runEndOfDayPayouts(day = new Date(), actorUserId?: string | null) {
  const batchDate = businessDay(day);

  // Every unpaid completed order whose completion date is on or before the
  // day being settled. Selecting by *date* rather than "updated before the end
  // of today" is what makes an order that slipped past a previous run get
  // picked up by the next one. Under the old window a day that was missed
  // never came back into range, so its commissions were stranded: the money
  // was owed and no run would ever pay it.
  const partnersWithWork = await prisma.commission.findMany({
    where: {
      partnerId: { not: null },
      status: 'PENDING',
      batchId: null,
      order: { status: 'COMPLETED', updatedAt: { lt: nextDayStart(batchDate) } },
    },
    select: { partnerId: true },
    distinct: ['partnerId'],
  });

  const result: BatchRunResult = { created: 0, paid: 0, processing: 0, skipped: 0, failed: 0 };

  for (const { partnerId } of partnersWithWork) {
    if (!partnerId) continue;
    try {
      const batch = await buildPartnerBatch(partnerId, batchDate, actorUserId);
      if (!batch) {
        result.skipped += 1;
        continue;
      }
      result.created += 1;
      const sent = await sendPartnerBatch(batch.id, actorUserId);
      if (sent.state === 'paid' || sent.state === 'already-paid') result.paid += 1;
      else result.processing += 1;
    } catch (error) {
      result.failed += 1;
      console.error(`End-of-day payout failed for partner ${partnerId}:`, error);
    }
  }

  return { batchDate, result };
}

/**
 * Reconcile every batch still awaiting confirmation. Called by the cron and
 * available to admins for a manual nudge.
 *
 * The actor matters here: a batch usually leaves sendPartnerBatch still
 * PROCESSING (Paystack does not always settle synchronously), so this is the
 * call that actually marks it PAID and releases the money. Omitting the actor
 * would make the settled audit entry anonymous for the common path and only
 * attributable for the rare synchronous one.
 */
export async function reconcileOpenBatches(actorUserId?: string | null) {
  const open = await prisma.partnerPayoutBatch.findMany({
    where: { status: { in: ['PROCESSING', 'PENDING'] }, reference: { not: null } },
    select: { id: true, reference: true },
  });

  let settled = 0;
  for (const batch of open) {
    if (!batch.reference) continue;
    try {
      const verified = await verifyTransfer(batch.reference);
      if (verified.data.status === 'success') {
        await settlePartnerBatch(batch.id, verified.data, actorUserId ?? null);
        void sendBatchPayoutReceipt(batch.id);
        settled += 1;
      } else if (verified.data.status === 'failed' || verified.data.status === 'reversed') {
        await prisma.partnerPayoutBatch.update({
          where: { id: batch.id },
          data: {
            status: 'FAILED',
            failureReason: verified.data.status,
            reference: null,
          },
        });
      }
    } catch (error) {
      console.error(`Batch reconcile failed for ${batch.id}:`, error);
    }
  }
  return { checked: open.length, settled };
}
