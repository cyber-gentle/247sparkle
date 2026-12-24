import { randomUUID } from 'node:crypto';
import prisma from '@/lib/db';
import { partnerPayoutFromOrder } from '@/lib/commission-rates';
import { NO_OPEN_REQUEST, OPEN_REQUEST_STATUSES } from '@/lib/cancellations';
import { createTransferRecipient, initiateTransfer, verifyTransfer } from '@/lib/paystack';
import { isPaystackNotFound } from '@/lib/paystack-errors';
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
 * An earning is paid one way only: by its own transfer (`payoutReference` set)
 * or inside a batch (`batchId` set, the reference living on the batch). Each
 * path refuses rows the other has claimed.
 *
 * A reference is reserved before money moves and is only replaced once Paystack
 * says that transfer is dead. If Paystack has no record of it, the same one is
 * sent again: Paystack accepts a reference once, so a retry cannot pay twice.
 */

export class PayoutError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

type TransferDetails = { transfer_code?: string; reference?: string };

// Transfers that ended without paying. Any status not listed here (or
// 'success') is treated as still in progress, so it is never sent again.
const DEAD_TRANSFER_STATUSES = ['failed', 'reversed', 'abandoned', 'blocked', 'rejected'];

/** Paystack holds the transfer until a person types in a code. */
const NEEDS_CODE =
  'Paystack is waiting for a confirmation code. Approve this transfer in Paystack, then turn off “Confirm transfers before sending” there.';

/** Paystack only accepts transfer references of 16-50 of these characters. */
const TRANSFER_REFERENCE_PATTERN = /^[a-z0-9_-]{16,50}$/;

function newTransferReference(kind: 'batch' | 'order'): string {
  return `${kind}-${randomUUID().replace(/-/g, '')}`;
}

type TransferCheck =
  | { state: 'success'; transfer: TransferDetails }
  | { state: 'processing'; needsCode?: boolean }
  | { state: 'dead'; reason: string }
  | { state: 'unknown-to-paystack' };

/** What became of a transfer. Throws when Paystack cannot be asked. */
async function checkTransfer(reference: string): Promise<TransferCheck> {
  try {
    const { data } = await verifyTransfer(reference);
    if (data.status === 'success') return { state: 'success', transfer: data };
    if (DEAD_TRANSFER_STATUSES.includes(data.status)) return { state: 'dead', reason: data.status };
    return { state: 'processing', needsCode: data.status === 'otp' };
  } catch (error) {
    if (isPaystackNotFound(error)) return { state: 'unknown-to-paystack' };
    throw error;
  }
}

/** The reference to send under, given what is known about the previous one. */
function referenceForSend(
  kind: 'batch' | 'order',
  previous: string | null,
  check: TransferCheck | null
): string {
  const reusable =
    previous && check?.state === 'unknown-to-paystack' && TRANSFER_REFERENCE_PATTERN.test(previous);
  return reusable ? previous : newTransferReference(kind);
}

/** Emails follow the money; one that fails must not disturb the payout itself. */
function notifyInBackground(email: Promise<unknown>): void {
  Promise.resolve(email).catch((error) => console.error('Payout email failed:', error));
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Transfer failed';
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
      cancellation: { select: { status: true } },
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
  if (hasOpenRequest(order.cancellation)) {
    throw new PayoutError('Payout is on hold until the refund request is settled', 409);
  }

  const amountKobo = partnerPayoutFromOrder(order.totalKobo, order.totalAmount);
  const record = await ensurePartnerPayoutRecord(orderId, actorUserId);
  if (!record) throw new PayoutError('Could not create payout record', 500);

  if (record.status === 'PAID') {
    return { state: 'already-paid' as const, record };
  }
  if (record.status === 'REJECTED') {
    throw new PayoutError('This order was refunded and the shop is not paid for it', 409);
  }
  if (record.batchId) {
    throw new PayoutError(
      'This order is already in a payout batch. Check or retry the batch on the Finance page.',
      409
    );
  }

  // A previous attempt exists: ask Paystack what happened before sending.
  let check: TransferCheck | null = null;
  if (record.payoutReference) {
    check = await checkTransfer(record.payoutReference);
    if (check.state === 'success') {
      const paidRecord = await markPayoutPaid(record.id, check.transfer);
      notifyInBackground(sendSinglePayoutReceipt(orderId));
      return { state: 'paid' as const, record: paidRecord };
    }
    if (check.state === 'processing') {
      return { state: 'processing' as const, record };
    }
  }

  const partner = order.partner;
  if (!partner.bankCode || !partner.accountNumber || !partner.accountName || !partner.bankName) {
    throw new PayoutError('Partner has no complete bank details on file', 409);
  }

  const recipient = await createTransferRecipient({
    accountNumber: partner.accountNumber,
    bankCode: partner.bankCode,
    accountName: partner.accountName,
  });

  const reference = referenceForSend('order', record.payoutReference, check);

  // Reserve the reference before sending. This only succeeds while the row is
  // exactly as we read it, so a second click, or a batch being built at the
  // same moment, cannot also pay this order.
  const claimed = await prisma.commission.updateMany({
    where: {
      id: record.id,
      status: 'PENDING',
      batchId: null,
      payoutReference: record.payoutReference,
    },
    data: {
      payoutReference: reference,
      payoutRecipientCode: recipient.data.recipient_code,
      payoutFailureReason: null,
    },
  });
  if (claimed.count !== 1) {
    throw new PayoutError('Another payout for this order is already in progress', 409);
  }

  let transfer: TransferDetails & { status: string };
  try {
    transfer = (
      await initiateTransfer({
        amountKobo,
        recipientCode: recipient.data.recipient_code,
        reference,
        reason: `247Sparkle partner payout for order ${orderId}`,
      })
    ).data;
  } catch (error) {
    const message = errorMessage(error);
    // The reference stays: the next attempt checks it before sending again.
    await prisma.commission.updateMany({
      where: { id: record.id, status: 'PENDING' },
      data: { payoutFailureReason: message.slice(0, 250) },
    });
    throw new PayoutError(message, 502);
  }

  if (transfer.status === 'success') {
    const paidRecord = await markPayoutPaid(record.id, transfer);
    notifyInBackground(sendSinglePayoutReceipt(orderId));
    return { state: 'paid' as const, record: paidRecord };
  }
  const updated = await prisma.commission.update({
    where: { id: record.id },
    data: {
      payoutTransferCode: transfer.transfer_code,
      payoutFailureReason: transfer.status === 'otp' ? NEEDS_CODE : null,
    },
  });
  return { state: 'processing' as const, record: updated };
}

function hasOpenRequest(request: { status: string } | null | undefined): boolean {
  return !!request && (OPEN_REQUEST_STATUSES as readonly string[]).includes(request.status);
}

/**
 * Record that a shop will not be paid for a refunded order. Refused once the
 * money has gone, or may be about to: the admin has to know that, not have it
 * silently left as it was.
 */
export async function withholdPartnerPayout(orderId: string, actorUserId: string): Promise<void> {
  const record = await ensurePartnerPayoutRecord(orderId, actorUserId);
  if (!record || record.status === 'REJECTED') return;
  const withheld = await prisma.commission.updateMany({
    where: { id: record.id, status: 'PENDING', batchId: null, payoutReference: null },
    data: { status: 'REJECTED', payoutFailureReason: 'Order refunded' },
  });
  if (withheld.count === 1) {
    await prisma.auditLog.create({
      data: {
        action: 'PARTNER_PAYOUT_WITHHELD',
        entityType: 'ORDER',
        entityId: orderId,
        userId: actorUserId,
        changes: JSON.stringify({ amountKobo: record.amountKobo }),
      },
    });
    return;
  }
  throw new PayoutError(
    record.status === 'PAID'
      ? 'The shop has already been paid for this order. Tick “Pay the shop” to finish the refund, and recover the money from the shop yourself.'
      : 'The shop’s payout for this order has already been started. Retry or check it on the Finance page first.',
    409
  );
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

  const check = await checkTransfer(record.payoutReference);
  if (check.state === 'success') {
    return markPayoutPaid(record.id, check.transfer);
  }
  if (check.state === 'dead') {
    // Free the earning, so tonight's batch (or an admin) can pay it afresh.
    return prisma.commission.update({
      where: { id: record.id },
      data: {
        payoutFailureReason: check.reason,
        payoutReference: null,
      },
    });
  }
  return record;
}

/**
 * Apply a Paystack transfer webhook to whichever payout owns the reference: a
 * single order or a batch. Unknown references and paid records are left alone.
 */
export async function applyTransferEvent(
  outcome: 'success' | 'failed' | 'reversed',
  transfer: { reference: string; transfer_code?: string }
): Promise<void> {
  const single = await prisma.commission.findUnique({
    where: { payoutReference: transfer.reference },
  });
  if (single) {
    if (single.status === 'PAID') return;
    if (outcome === 'success') {
      await markPayoutPaid(single.id, transfer);
      notifyInBackground(sendSinglePayoutReceipt(single.orderId));
    } else {
      await prisma.commission.updateMany({
        where: { id: single.id, status: 'PENDING', payoutReference: transfer.reference },
        data: { payoutFailureReason: outcome, payoutReference: null },
      });
    }
    return;
  }

  const batch = await prisma.partnerPayoutBatch.findUnique({
    where: { reference: transfer.reference },
  });
  if (!batch || batch.status === 'PAID') return;
  if (outcome === 'success') {
    await settlePartnerBatch(batch.id, transfer);
    notifyInBackground(sendBatchPayoutReceipt(batch.id));
  } else {
    await failPartnerBatch(batch.id, transfer.reference, outcome, { transferIsDead: true });
  }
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
  /** Unfinished payouts from earlier runs that this run picked up again. */
  retried: number;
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
      // An order with its own transfer under way is settled by that transfer.
      payoutReference: null,
      order: { status: 'COMPLETED', updatedAt: { lt: dayEnd }, ...NO_OPEN_REQUEST },
    },
    include: { order: { select: { updatedAt: true } } },
  });

  if (pending.length === 0) return null;

  const amountKobo = pending.reduce((sum, c) => sum + c.amountKobo, 0);

  const batch = await prisma.$transaction(async (tx) => {
    const created = await tx.partnerPayoutBatch.create({
      data: {
        partnerId,
        batchDate,
        amountKobo,
        orderCount: pending.length,
        status: 'PENDING',
      },
    });
    const attached = await tx.commission.updateMany({
      where: {
        id: { in: pending.map((c) => c.id) },
        status: 'PENDING',
        batchId: null,
        payoutReference: null,
      },
      data: { batchId: created.id },
    });
    // An order was paid on its own while we were adding up. Roll back rather
    // than send a total that includes it; the next run builds a correct batch.
    if (attached.count !== pending.length) {
      throw new PayoutError('Orders changed while the batch was being built', 409);
    }
    return created;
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
 * Take out of an unsent batch any order it should not pay for, and return what
 * it still owes. That is an order already paid by its own transfer (possible in
 * old batches), or one the customer has since asked to be refunded for.
 */
async function removeOrdersNotOwed(batch: { id: string; amountKobo: number }): Promise<number> {
  const rows = await prisma.commission.findMany({
    where: { batchId: batch.id },
    include: { order: { select: { cancellation: { select: { status: true } } } } },
  });
  const held = rows.filter((row) => hasOpenRequest(row.order?.cancellation)).map((row) => row.id);
  if (held.length === 0 && !rows.some((row) => row.status === 'PAID' || row.payoutReference)) {
    return batch.amountKobo;
  }

  for (const row of rows) {
    if (row.status === 'PAID' || !row.payoutReference) continue;
    const check = await checkTransfer(row.payoutReference);
    if (check.state === 'processing') {
      throw new PayoutError('An order in this batch has its own transfer still in progress', 409);
    }
    if (check.state === 'success') {
      await markPayoutPaid(row.id, check.transfer);
    } else {
      await prisma.commission.update({ where: { id: row.id }, data: { payoutReference: null } });
    }
  }

  return prisma.$transaction(async (tx) => {
    await tx.commission.updateMany({
      where: { batchId: batch.id, OR: [{ status: 'PAID' }, { id: { in: held } }] },
      data: { batchId: null },
    });
    const owed = await tx.commission.findMany({ where: { batchId: batch.id } });
    if (owed.length === 0) {
      await tx.partnerPayoutBatch.delete({ where: { id: batch.id } });
      return 0;
    }
    const amountKobo = owed.reduce((sum, row) => sum + row.amountKobo, 0);
    await tx.partnerPayoutBatch.update({
      where: { id: batch.id },
      data: { amountKobo, orderCount: owed.length },
    });
    return amountKobo;
  });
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

  let check: TransferCheck | null = null;
  if (batch.reference) {
    check = await checkTransfer(batch.reference);
    if (check.state === 'success') {
      const settled = await settlePartnerBatch(batch.id, check.transfer, actorUserId);
      notifyInBackground(sendBatchPayoutReceipt(batch.id));
      return { state: 'paid' as const, batch: settled };
    }
    if (check.state === 'processing') {
      return { state: 'processing' as const, batch };
    }
  }

  const amountKobo = await removeOrdersNotOwed(batch);
  if (amountKobo === 0) return { state: 'already-paid' as const, batch };

  const bank = batch.partner;
  if (!bank.bankCode || !bank.accountNumber || !bank.accountName) {
    const message = 'Partner has no complete bank details on file';
    await failPartnerBatch(batch.id, batch.reference, message);
    throw new PayoutError(message, 409);
  }

  let recipientCode: string;
  try {
    const recipient = await createTransferRecipient({
      accountNumber: bank.accountNumber,
      bankCode: bank.bankCode,
      accountName: bank.accountName,
    });
    recipientCode = recipient.data.recipient_code;
  } catch (error) {
    await failPartnerBatch(batch.id, batch.reference, errorMessage(error));
    throw error;
  }

  const reference = referenceForSend('batch', batch.reference, check);

  // Reserve the reference before sending. Only one of two simultaneous runs
  // can do this, so only one of them goes on to send money.
  const claimed = await prisma.partnerPayoutBatch.updateMany({
    where: { id: batch.id, status: { not: 'PAID' }, reference: batch.reference },
    data: { status: 'PROCESSING', reference, recipientCode, failureReason: null },
  });
  if (claimed.count !== 1) {
    return { state: 'processing' as const, batch };
  }

  // Only the transfer itself is inside the try: once Paystack has accepted it,
  // a problem on our side must never be recorded as a failed payout.
  let transfer: TransferDetails & { status: string };
  try {
    transfer = (
      await initiateTransfer({
        amountKobo,
        recipientCode,
        reference,
        reason: `247Sparkle partner payout ${batch.batchDate.toISOString().slice(0, 10)}`,
      })
    ).data;
  } catch (error) {
    const message = errorMessage(error);
    // The reference stays: the retry checks it before sending again.
    await failPartnerBatch(batch.id, reference, message);
    notifyInBackground(sendPayoutFailureNotice(batch.id, message));
    throw new PayoutError(message, 502);
  }

  if (transfer.status === 'success') {
    const settled = await settlePartnerBatch(batch.id, transfer, actorUserId);
    notifyInBackground(sendBatchPayoutReceipt(batch.id));
    return { state: 'paid' as const, batch: settled };
  }
  await prisma.partnerPayoutBatch.update({
    where: { id: batch.id },
    data: {
      transferCode: transfer.transfer_code,
      failureReason: transfer.status === 'otp' ? NEEDS_CODE : null,
    },
  });
  return { state: 'processing' as const, batch };
}

/**
 * Mark a batch FAILED so it shows up for a retry. Never touches a batch that is
 * PAID or has moved on to another reference.
 */
async function failPartnerBatch(
  batchId: string,
  reference: string | null,
  reason: string,
  { transferIsDead = false }: { transferIsDead?: boolean } = {}
) {
  await prisma.partnerPayoutBatch.updateMany({
    where: { id: batchId, reference, status: { not: 'PAID' } },
    data: {
      status: 'FAILED',
      failureReason: reason.slice(0, 250),
      ...(transferIsDead ? { reference: null } : {}),
    },
  });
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
        // The transfer reference lives on the batch. `payoutReference` is unique
        // per order, so copying it here fails for any batch of two or more.
        ...(transfer.transfer_code ? { payoutTransferCode: transfer.transfer_code } : {}),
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
 * End-of-day run: pick up payouts an earlier run could not finish, then build
 * and send a batch for every partner with unpaid completed orders. Failures are
 * recorded per payout and never stop the others.
 *
 * `retryOncePerDay` is for the scheduler, which calls this many times a day: a
 * payout already attempted today waits until tomorrow, so a shop with, say, a
 * closed bank account gets one failure email a day rather than one per run. An
 * admin pressing the button retries everything at once.
 */
export async function runEndOfDayPayouts(
  day = new Date(),
  actorUserId?: string | null,
  { retryOncePerDay = false }: { retryOncePerDay?: boolean } = {}
) {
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
      payoutReference: null,
      order: {
        status: 'COMPLETED',
        updatedAt: { lt: nextDayStart(batchDate) },
        ...NO_OPEN_REQUEST,
      },
    },
    select: { partnerId: true },
    distinct: ['partnerId'],
  });

  const result: BatchRunResult = {
    created: 0,
    paid: 0,
    processing: 0,
    skipped: 0,
    failed: 0,
    retried: 0,
  };
  const attempt = async (label: string, send: () => Promise<{ state: string }>) => {
    try {
      const sent = await send();
      if (sent.state === 'paid' || sent.state === 'already-paid') result.paid += 1;
      else result.processing += 1;
    } catch (error) {
      result.failed += 1;
      console.error(`End-of-day payout failed for ${label}:`, error);
    }
  };

  // Orders in an unpaid batch are invisible to the search for new work above,
  // so unless they are retried here nothing would ever pay them.
  const unfinishedBatches = await prisma.partnerPayoutBatch.findMany({
    where: { status: { not: 'PAID' } },
    select: { id: true, updatedAt: true },
  });
  const unfinishedSingles = await prisma.commission.findMany({
    where: {
      partnerId: { not: null },
      status: 'PENDING',
      batchId: null,
      payoutReference: { not: null },
    },
    select: { orderId: true, updatedAt: true },
  });
  const today = businessDay(new Date());
  const isDue = (payout: { updatedAt: Date }) => !retryOncePerDay || payout.updatedAt < today;

  for (const { id } of unfinishedBatches.filter(isDue)) {
    result.retried += 1;
    await attempt(`batch ${id}`, () => sendPartnerBatch(id, actorUserId));
  }
  for (const { orderId } of unfinishedSingles.filter(isDue)) {
    result.retried += 1;
    await attempt(`order ${orderId}`, () =>
      initiatePartnerPayout(orderId, actorUserId ?? undefined)
    );
  }
  // Includes batches not due yet: the search for new work must not resend them.
  const alreadyTried = new Set(unfinishedBatches.map((batch) => batch.id));

  for (const { partnerId } of partnersWithWork) {
    if (!partnerId) continue;
    try {
      const batch = await buildPartnerBatch(partnerId, batchDate, actorUserId);
      // Today's batch was already sent or retried: orders completed since then
      // go into the next day's.
      if (!batch || batch.status === 'PAID' || alreadyTried.has(batch.id)) {
        result.skipped += 1;
        continue;
      }
      result.created += 1;
      await attempt(`partner ${partnerId}`, () => sendPartnerBatch(batch.id, actorUserId));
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
  // FAILED is included: a transfer we lost contact with may have gone through.
  const open = await prisma.partnerPayoutBatch.findMany({
    where: { status: { not: 'PAID' }, reference: { not: null } },
    select: { id: true, reference: true },
  });

  let settled = 0;
  for (const batch of open) {
    if (!batch.reference) continue;
    try {
      const check = await checkTransfer(batch.reference);
      if (check.state === 'success') {
        await settlePartnerBatch(batch.id, check.transfer, actorUserId ?? null);
        notifyInBackground(sendBatchPayoutReceipt(batch.id));
        settled += 1;
      } else if (check.state === 'dead') {
        await failPartnerBatch(batch.id, batch.reference, check.reason, { transferIsDead: true });
      } else if (check.state === 'processing' && check.needsCode) {
        await prisma.partnerPayoutBatch.updateMany({
          where: { id: batch.id, reference: batch.reference, status: { not: 'PAID' } },
          data: { failureReason: NEEDS_CODE },
        });
      }
    } catch (error) {
      console.error(`Batch reconcile failed for ${batch.id}:`, error);
    }
  }
  return { checked: open.length, settled };
}
