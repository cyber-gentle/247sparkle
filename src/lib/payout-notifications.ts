import prisma from '@/lib/db';
import { sendEmail } from '@/lib/email';
import { logger } from '@/lib/logger';
import { formatOrderNumber } from '@/lib/order-utils';

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://www.247sparkle.com').replace(
    /\/$/,
    ''
  );
}

function naira(kobo: number): string {
  return `₦${(kobo / 100).toLocaleString('en-NG')}`;
}

async function partnerRecipient(partnerId: string) {
  const partner = await prisma.partner.findUnique({
    where: { id: partnerId },
    select: { businessName: true, user: { select: { email: true, fullName: true } } },
  });
  return partner;
}

/**
 * Receipt for a paid end-of-day batch. Includes which orders it covers so a
 * partner can reconcile their own books, and never claims more than the batch
 * record proves.
 */
export async function sendBatchPayoutReceipt(batchId: string): Promise<boolean> {
  const batch = await prisma.partnerPayoutBatch.findUnique({
    where: { id: batchId },
    include: {
      partner: { select: { businessName: true, userId: true } },
      commissions: { include: { order: { select: { id: true } } } },
    },
  });

  if (!batch) return false;
  const recipient = await partnerRecipient(batch.partnerId);
  if (!recipient?.user.email) {
    logger.warn('payout_receipt_skipped', { batchId, reason: 'NO_RECIPIENT' });
    return false;
  }

  const date = batch.batchDate.toISOString().slice(0, 10);
  const orders = batch.commissions.map((c) => formatOrderNumber(c.order.id));
  const earningsUrl = `${siteUrl()}/partner/dashboard#earnings`;

  const result = await sendEmail({
    to: recipient.user.email,
    subject: `You've been paid ${naira(batch.amountKobo)} — 247Sparkle`,
    text: [
      `Hello ${recipient.user.fullName},`,
      '',
      `We've sent ${naira(batch.amountKobo)} to your bank account for ${batch.orderCount} completed order${batch.orderCount === 1 ? '' : 's'}.`,
      '',
      `Batch date: ${date}`,
      `Orders covered: ${orders.join(', ')}`,
      `Paystack reference: ${batch.reference ?? '—'}`,
      '',
      `See your earnings: ${earningsUrl}`,
      '',
      '— 247Sparkle Laundry & Cleaning Services',
    ].join('\n'),
    html: `
      <p>Hello ${recipient.user.fullName},</p>
      <p>We&rsquo;ve sent <strong>${naira(batch.amountKobo)}</strong> to your bank account for
      ${batch.orderCount} completed order${batch.orderCount === 1 ? '' : 's'}.</p>
      <p>
        <strong>Batch date:</strong> ${date}<br />
        <strong>Orders covered:</strong> ${orders.join(', ')}<br />
        <strong>Paystack reference:</strong> ${batch.reference ?? '—'}
      </p>
      <p><a href="${earningsUrl}">See your earnings</a></p>
      <p>&mdash; 247Sparkle Laundry &amp; Cleaning Services</p>
    `,
  });

  if (result.delivered) {
    await prisma.auditLog.create({
      data: {
        action: 'PARTNER_PAYOUT_RECEIPT_SENT',
        entityType: 'PARTNER',
        entityId: batch.partnerId,
        changes: JSON.stringify({ batchId }),
      },
    });
  }
  return result.delivered;
}

/** Tell a partner their payout attempt failed, so silence is never ambiguous. */
export async function sendPayoutFailureNotice(batchId: string, reason: string): Promise<boolean> {
  const batch = await prisma.partnerPayoutBatch.findUnique({
    where: { id: batchId },
    select: { partnerId: true, amountKobo: true, batchDate: true },
  });
  if (!batch) return false;

  const recipient = await partnerRecipient(batch.partnerId);
  if (!recipient?.user.email) return false;

  const result = await sendEmail({
    to: recipient.user.email,
    subject: 'A payout to your account needs attention — 247Sparkle',
    text: [
      `Hello ${recipient.user.fullName},`,
      '',
      `Your payout of ${naira(batch.amountKobo)} could not be completed.`,
      `Reason: ${reason}`,
      '',
      'Our team will retry automatically. If your bank details changed, update them in your profile or contact support.',
      '',
      '— 247Sparkle Laundry & Cleaning Services',
    ].join('\n'),
    html: `
      <p>Hello ${recipient.user.fullName},</p>
      <p>Your payout of <strong>${naira(batch.amountKobo)}</strong> could not be completed.</p>
      <p><strong>Reason:</strong> ${reason}</p>
      <p>Our team will retry automatically. If your bank details changed, update them in your
      profile or contact support.</p>
      <p>&mdash; 247Sparkle Laundry &amp; Cleaning Services</p>
    `,
  });
  return result.delivered;
}

/** Receipt for a one-off (non-batch) partner payout. */
export async function sendSinglePayoutReceipt(orderId: string): Promise<boolean> {
  const payout = await prisma.commission.findFirst({
    where: { orderId, partnerId: { not: null } },
    include: { partner: { select: { businessName: true } } },
  });
  if (!payout || !payout.partnerId || payout.status !== 'PAID') return false;

  const recipient = await partnerRecipient(payout.partnerId);
  if (!recipient?.user.email) return false;

  const earningsUrl = `${siteUrl()}/partner/dashboard#earnings`;
  const result = await sendEmail({
    to: recipient.user.email,
    subject: `You've been paid ${naira(payout.amountKobo)} — 247Sparkle`,
    text: [
      `Hello ${recipient.user.fullName},`,
      '',
      `We've sent ${naira(payout.amountKobo)} to your bank account for order ${formatOrderNumber(orderId)}.`,
      '',
      `See your earnings: ${earningsUrl}`,
      '',
      '— 247Sparkle Laundry & Cleaning Services',
    ].join('\n'),
    html: `
      <p>Hello ${recipient.user.fullName},</p>
      <p>We&rsquo;ve sent <strong>${naira(payout.amountKobo)}</strong> to your bank account for
      order <strong>${formatOrderNumber(orderId)}</strong>.</p>
      <p><a href="${earningsUrl}">See your earnings</a></p>
      <p>&mdash; 247Sparkle Laundry &amp; Cleaning Services</p>
    `,
  });
  return result.delivered;
}
