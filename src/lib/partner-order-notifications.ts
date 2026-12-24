import prisma from '@/lib/db';
import { sendEmail } from '@/lib/email';
import { logger } from '@/lib/logger';
import { formatOrderNumber } from '@/lib/order-utils';
import { partnerPayoutFromOrder } from '@/lib/commission-rates';
import { koboToNaira } from '@/lib/money';

/**
 * Partner-facing order notifications.
 *
 * The customer already hears about every status change; the shop did not hear
 * anything at all, which meant a routed order could sit unnoticed until its
 * response window lapsed. This closes that gap.
 */

function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://www.247sparkle.com').replace(
    /\/$/,
    ''
  );
}

/** Minutes until the response deadline, for copy that tells the shop how long it has. */
function minutesLeft(dueAt: Date | null, now: Date): number | null {
  if (!dueAt) return null;
  return Math.max(0, Math.round((dueAt.getTime() - now.getTime()) / 60_000));
}

/**
 * Tell a shop an order has just been routed to them and is waiting on an
 * answer. Deliberately says what happens if they do nothing, because that is
 * the part they need to act on.
 *
 * An order already in cleaning needs no answer: an admin has recorded that this
 * shop has the items, so the shop is told that instead.
 */
export async function sendPartnerNewOrderNotice(
  orderId: string,
  now: Date = new Date()
): Promise<boolean> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      status: true,
      partnerResponseDueAt: true,
      totalKobo: true,
      totalAmount: true,
      serviceType: true,
      _count: { select: { items: true } },
      partner: {
        select: {
          id: true,
          businessName: true,
          user: { select: { email: true, fullName: true } },
        },
      },
    },
  });

  const recipient = order?.partner;
  if (!order || !recipient?.user.email) {
    logger.warn('partner_order_notice_skipped', {
      orderId,
      reason: order ? 'NO_RECIPIENT' : 'ORDER_NOT_FOUND',
    });
    return false;
  }

  const orderLabel = formatOrderNumber(order.id);
  const dashboardUrl = `${siteUrl()}/partner/dashboard`;
  const left = minutesLeft(order.partnerResponseDueAt, now);
  const windowCopy =
    left === null
      ? 'Please accept or decline it from your dashboard.'
      : left >= 60
        ? `Please accept or decline within ${Math.round(left / 60)} hour${Math.round(left / 60) === 1 ? '' : 's'}.`
        : `Please accept or decline within ${left} minute${left === 1 ? '' : 's'}.`;
  const itemCount = order._count.items;
  const payoutKobo = partnerPayoutFromOrder(order.totalKobo, order.totalAmount);
  const naira = (kobo: number) => `₦${koboToNaira(kobo).toLocaleString('en-NG')}`;
  const payoutCopy = payoutKobo > 0 ? `Payout to you: ${naira(payoutKobo)}.` : '';

  const inCleaning = order.status === 'IN_CLEANING';
  const intro = inCleaning
    ? `has been recorded as being cleaned at ${recipient.businessName}.`
    : `has been routed to ${recipient.businessName} and is waiting for you to accept it.`;
  const nextStep = inCleaning
    ? 'Mark it ready from your dashboard when it is finished. If you do not have these items, contact support.'
    : windowCopy;
  const lapseCopy = inCleaning
    ? ''
    : 'If the window passes, the order is offered to another shop so the customer is not kept waiting.';

  const result = await sendEmail({
    to: recipient.user.email,
    subject: inCleaning
      ? `Order ${orderLabel} is with your shop — 247Sparkle`
      : `New order ${orderLabel} is waiting for your answer — 247Sparkle`,
    text: [
      `Hello ${recipient.user.fullName},`,
      '',
      `${orderLabel} ${intro}`,
      itemCount > 0 ? `${itemCount} item${itemCount === 1 ? '' : 's'}.` : '',
      payoutCopy,
      '',
      nextStep,
      lapseCopy,
      '',
      `Your dashboard: ${dashboardUrl}`,
      '',
      '— 247Sparkle Laundry & Cleaning Services',
    ]
      .filter((line) => line !== '')
      .join('\n'),
    html: `
      <p>Hello ${recipient.user.fullName},</p>
      <p><strong>${orderLabel}</strong> ${intro}</p>
      ${itemCount > 0 ? `<p>${itemCount} item${itemCount === 1 ? '' : 's'}.</p>` : ''}
      ${payoutCopy ? `<p>${payoutCopy}</p>` : ''}
      <p>${nextStep}</p>
      ${lapseCopy ? `<p>${lapseCopy}</p>` : ''}
      <p><a href="${dashboardUrl}">Open your dashboard</a></p>
      <p>&mdash; 247Sparkle Laundry &amp; Cleaning Services</p>
    `,
  });

  if (result.delivered) {
    await prisma.auditLog.create({
      data: {
        action: 'PARTNER_NEW_ORDER_NOTICE_SENT',
        entityType: 'ORDER',
        entityId: orderId,
        changes: JSON.stringify({ partnerId: recipient.id }),
      },
    });
  }
  return result.delivered;
}
