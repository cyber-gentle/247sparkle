import prisma from '@/lib/db';
import { sendEmail } from '@/lib/email';
import { logger } from '@/lib/logger';
import type { OrderStatus } from '@/lib/order-state';
import { formatOrderNumber } from '@/lib/order-utils';
import { isDropoffOrder } from '@/lib/dropoff';
import { describeBooking } from '@/lib/booking-schedule';

/**
 * Customer-facing copy for each status a customer should hear about.
 *
 * Statuses that are purely internal (`PENDING`, `PAID_UNASSIGNED`) are
 * deliberately absent: the customer has just completed checkout and does not
 * need a second email restating it.
 */
const STATUS_COPY: Partial<Record<OrderStatus, { subject: string; headline: string }>> = {
  RIDER_ASSIGNED: {
    subject: 'A rider has been assigned to your 247Sparkle order',
    headline: 'A rider has been assigned to collect your items.',
  },
  SCHEDULED: {
    subject: 'Your 247Sparkle service visit is scheduled',
    headline: 'Your service visit has been scheduled. Our team will arrive as planned.',
  },
  PICKED_UP: {
    subject: 'Your 247Sparkle items have been picked up',
    headline: 'Your items have been collected and are on the way to be cleaned.',
  },
  IN_CLEANING: {
    subject: 'Your 247Sparkle order is being cleaned',
    headline: 'Your items are now being cleaned with care.',
  },
  IN_PROGRESS: {
    subject: 'Your 247Sparkle service is in progress',
    headline: 'Our team is on site and your service is currently in progress.',
  },
  OUT_FOR_DELIVERY: {
    subject: 'Your 247Sparkle order is out for delivery',
    headline: 'Your clean items are out for delivery and will reach you soon.',
  },
  COMPLETED: {
    subject: 'Your 247Sparkle order is complete',
    headline: 'Your order is complete. Thank you for choosing 247Sparkle!',
  },
};

export function getOrderStatusCopy(status: OrderStatus) {
  return STATUS_COPY[status];
}

/**
 * A drop-off customer takes their items to a shop and collects them, so the
 * rider wording above would be wrong for them ("on the way", "out for
 * delivery"). These say what actually happens, and where.
 */
export function getDropoffStatusCopy(
  status: OrderStatus,
  shop: { businessName: string; address: string } | null
): { subject: string; headline: string } | undefined {
  const where = shop ? `${shop.businessName}, ${shop.address}` : 'your partner shop';
  switch (status) {
    case 'IN_CLEANING':
      return {
        subject: 'Your 247Sparkle items have been received',
        headline: `${shop?.businessName ?? 'The shop'} has received your items and they are now being cleaned.`,
      };
    case 'OUT_FOR_DELIVERY':
      return {
        subject: 'Your 247Sparkle items are ready to collect',
        headline: `Your clean items are ready. Please collect them from ${where}.`,
      };
    case 'COMPLETED':
      return {
        subject: 'Your 247Sparkle order is complete',
        headline:
          'Your items have been collected and your order is complete. Thank you for choosing 247Sparkle!',
      };
    default:
      return undefined;
  }
}

/**
 * Tell a drop-off customer which shop to take their items to. Sent when the
 * shop accepts, not when the order is routed: until then the shop can still
 * decline and the address would change.
 */
export async function sendDropoffInstructions(orderId: string): Promise<boolean> {
  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        customer: { select: { user: { select: { email: true, fullName: true } } } },
        partner: {
          select: {
            businessName: true,
            address: true,
            openingTime: true,
            closingTime: true,
            user: { select: { phone: true } },
          },
        },
      },
    });
    const user = order?.customer?.user;
    const shop = order?.partner;
    if (!order || !user?.email || !shop) {
      logger.warn('dropoff_instructions_skipped', { orderId, reason: 'NO_RECIPIENT_OR_SHOP' });
      return false;
    }

    const orderNumber = formatOrderNumber(orderId);
    const orderLink = buildOrderLink(orderId);
    const hours =
      shop.openingTime && shop.closingTime ? `Open ${shop.openingTime} to ${shop.closingTime}` : '';
    const phone = shop.user.phone ? `Phone: ${shop.user.phone}` : '';

    const lines = [`Shop: ${shop.businessName}`, `Address: ${shop.address}`, phone, hours].filter(
      Boolean
    );

    const result = await sendEmail({
      to: user.email,
      subject: `Where to drop off your 247Sparkle order ${orderNumber}`,
      text: [
        `Hello ${user.fullName},`,
        '',
        `${shop.businessName} has confirmed your order. Please bring your items to:`,
        '',
        ...lines,
        '',
        `Say your order number, ${orderNumber}, when you arrive. We will email you when the shop has received your items and again when they are ready to collect.`,
        '',
        `Track your order: ${orderLink}`,
        '',
        '— 247Sparkle Laundry & Cleaning Services',
      ].join('\n'),
      html: `
        <p>Hello ${user.fullName},</p>
        <p>${shop.businessName} has confirmed your order. Please bring your items to:</p>
        <p>${lines.join('<br />')}</p>
        <p>Say your order number, <strong>${orderNumber}</strong>, when you arrive. We will email you when the shop has received your items and again when they are ready to collect.</p>
        <p><a href="${orderLink}">Track your order</a></p>
        <p>— 247Sparkle Laundry &amp; Cleaning Services</p>
      `,
    });
    return result.delivered;
  } catch (error) {
    logger.error('dropoff_instructions_failed', { orderId, error });
    return false;
  }
}

function buildOrderLink(orderId: string): string {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://www.247sparkle.com';
  return `${baseUrl.replace(/\/$/, '')}/customer/orders/${orderId}`;
}

/**
 * Emails the customer that their order moved to a new status.
 *
 * This is best-effort, non-blocking infrastructure: a notification failure must
 * never roll back or fail an already-committed order transition, so every error
 * is caught and logged rather than thrown. Returns `true` only when a message
 * was actually handed to the provider.
 */
export async function notifyOrderStatusChange(
  orderId: string,
  status: OrderStatus
): Promise<boolean> {
  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        serviceType: true,
        pickupOption: true,
        scheduledDate: true,
        scheduledTime: true,
        partner: { select: { businessName: true, address: true } },
        customer: { select: { user: { select: { email: true, fullName: true } } } },
      },
    });

    const user = order?.customer?.user;
    // The customer hears the drop-off wording when there is no rider to speak of.
    const copy =
      order && isDropoffOrder(order)
        ? (getDropoffStatusCopy(status, order.partner) ?? STATUS_COPY[status])
        : STATUS_COPY[status];
    if (!copy) return false;
    if (!order || !user?.email) {
      logger.warn('order_notification_skipped', { orderId, status, reason: 'NO_RECIPIENT' });
      return false;
    }

    const orderLink = buildOrderLink(orderId);
    const orderNumber = formatOrderNumber(orderId);
    const service = order.serviceType.replace(/_/g, ' ').toLowerCase();
    // Only while the booked time is still ahead of the customer.
    const booking = ['RIDER_ASSIGNED', 'SCHEDULED'].includes(status)
      ? describeBooking(order)
      : null;

    const result = await sendEmail({
      to: user.email,
      subject: copy.subject,
      text: [
        `Hello ${user.fullName},`,
        '',
        copy.headline,
        '',
        `Service: ${service}`,
        `Order: ${orderNumber}`,
        ...(booking ? [`${booking.label}: ${booking.when}`] : []),
        '',
        `Track your order: ${orderLink}`,
        '',
        '— 247Sparkle Laundry & Cleaning Services',
      ].join('\n'),
      html: `
        <p>Hello ${user.fullName},</p>
        <p>${copy.headline}</p>
        <p>
          <strong>Service:</strong> ${service}<br />
          <strong>Order:</strong> ${orderNumber}
          ${booking ? `<br /><strong>${booking.label}:</strong> ${booking.when}` : ''}
        </p>
        <p><a href="${orderLink}">Track your order</a></p>
        <p>— 247Sparkle Laundry &amp; Cleaning Services</p>
      `,
    });

    if (!result.delivered) {
      // `EMAIL_NOT_CONFIGURED` is expected until a provider key is supplied.
      logger.warn('order_notification_not_delivered', {
        orderId,
        status,
        reason: result.reason,
      });
      return false;
    }

    logger.info('order_notification_sent', { orderId, status });
    return true;
  } catch (error) {
    logger.error('order_notification_failed', { orderId, status, error });
    return false;
  }
}
