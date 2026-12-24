import prisma from '@/lib/db';
import { sendEmail, isEmailConfigured } from '@/lib/email';
import { logger } from '@/lib/logger';
import { formatOrderNumber } from '@/lib/order-utils';

/**
 * Tell the admins an order needs a person.
 *
 * The platform routes orders automatically (shop at pickup, rider for the
 * return leg). When that cannot find anyone, the order stops moving and,
 * until now, nothing said so: it sat unseen until a customer complained.
 * These alerts are the "manual attention" half of the automation.
 *
 * One alert per order and reason. The audit log is the memory, so the sweep
 * that retries every ten minutes cannot send the same email again and again.
 */
export type AdminAttentionReason =
  | 'NO_PARTNER_AVAILABLE'
  | 'NO_PARTNER_FOR_DROPOFF'
  | 'NO_RIDER_FOR_RETURN'
  | 'NO_RIDER_FOR_PICKUP'
  | 'DUPLICATE_PAYMENT'
  | 'PAID_AFTER_CANCEL';

const ALERT_ACTION = 'ADMIN_ATTENTION_ALERT';

const COPY: Record<AdminAttentionReason, { subject: string; body: string; action: string }> = {
  NO_PARTNER_AVAILABLE: {
    subject: 'needs a laundry shop',
    body: 'No approved shop is available to take this order, so it is unassigned.',
    action:
      'Open the order and route it to a shop. Shops that missed it are asked again after a few hours, but a shop that declined is not.',
  },
  NO_PARTNER_FOR_DROPOFF: {
    subject: 'needs a shop for drop-off',
    body: 'The customer has paid and will drop their items at a shop, but no approved shop is available to take this order, so they cannot be told where to go.',
    action:
      'Open the order and route it to a shop. Shops that missed it are asked again after a few hours, but a shop that declined is not.',
  },
  NO_RIDER_FOR_PICKUP: {
    subject: 'needs a rider for pickup',
    body: 'Every rider on duty has declined or not answered this pickup, so it is back in the open jobs list with nobody assigned.',
    action: 'Open the order and assign a rider, or contact riders to take it from the open list.',
  },
  DUPLICATE_PAYMENT: {
    subject: 'was paid for twice',
    body: 'A second successful payment arrived for an order that was already paid.',
    action: 'Find both payments in the Paystack dashboard and refund the extra one.',
  },
  PAID_AFTER_CANCEL: {
    subject: 'was paid for after it was cancelled',
    body: 'The customer completed payment for an order that had already been cancelled. The order stays cancelled.',
    action: 'Refund the payment in the Paystack dashboard, then mark it refunded.',
  },
  NO_RIDER_FOR_RETURN: {
    subject: 'needs a rider for delivery',
    body: 'The shop has finished cleaning this order, but no rider is on duty to deliver it back to the customer.',
    action: 'Open the order and assign a rider for the return delivery.',
  },
};

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://www.247sparkle.com').replace(
    /\/$/,
    ''
  );
}

/**
 * Who hears about it. An explicit list wins; otherwise every admin account, so
 * the alert works without any extra setup.
 */
async function recipients(): Promise<string[]> {
  const configured = (process.env.ADMIN_ALERT_EMAIL ?? process.env.LEAD_ALERT_EMAIL ?? '')
    .split(',')
    .map((address) => address.trim())
    .filter(Boolean);
  if (configured.length > 0) return configured;

  const admins = await prisma.user.findMany({
    where: { role: 'ADMIN' },
    select: { email: true },
  });
  return admins.map((admin) => admin.email).filter((email): email is string => Boolean(email));
}

/**
 * Raise the alert once. Returns true only when a new alert was delivered.
 * Never throws: it runs on the back of an order action that already succeeded.
 */
export async function raiseAdminAttention(
  orderId: string,
  reason: AdminAttentionReason
): Promise<boolean> {
  try {
    const already = await prisma.auditLog.findFirst({
      where: {
        action: ALERT_ACTION,
        entityType: 'ORDER',
        entityId: orderId,
        changes: { contains: `"reason":"${reason}"` },
      },
      select: { id: true },
    });
    if (already) return false;

    if (!isEmailConfigured()) {
      logger.warn('admin_alert_skipped', { orderId, reason, why: 'EMAIL_NOT_CONFIGURED' });
      return false;
    }

    const to = await recipients();
    if (to.length === 0) {
      logger.warn('admin_alert_skipped', { orderId, reason, why: 'NO_RECIPIENTS' });
      return false;
    }

    const copy = COPY[reason];
    const label = formatOrderNumber(orderId);
    const link = `${siteUrl()}/admin/orders`;

    let delivered = 0;
    for (const address of to) {
      const result = await sendEmail({
        to: address,
        subject: `Order ${label} ${copy.subject} — 247Sparkle`,
        text: [
          `Order ${label} needs your attention.`,
          '',
          copy.body,
          copy.action,
          '',
          `Admin orders: ${link}`,
        ].join('\n'),
        html: `
          <p>Order <strong>${label}</strong> needs your attention.</p>
          <p>${copy.body}</p>
          <p>${copy.action}</p>
          <p><a href="${link}">Open admin orders</a></p>
        `,
      });
      if (result.delivered) delivered += 1;
    }

    if (delivered === 0) {
      // Not recorded, so the next sweep tries again.
      logger.error('admin_alert_not_delivered', { orderId, reason });
      return false;
    }

    await prisma.auditLog.create({
      data: {
        action: ALERT_ACTION,
        entityType: 'ORDER',
        entityId: orderId,
        changes: JSON.stringify({ reason, recipients: delivered }),
      },
    });
    return true;
  } catch (error) {
    logger.error('admin_alert_failed', {
      orderId,
      reason,
      error: error instanceof Error ? error.message : 'unknown',
    });
    return false;
  }
}
