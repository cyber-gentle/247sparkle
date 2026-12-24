import type { Prisma } from '@prisma/client';

/**
 * Rules for cancelling and refunding an order, shared by the customer page, the
 * admin decision and the payout run so they cannot disagree.
 */

/** A request nobody has finished dealing with: undecided, or owed but unsent. */
export const OPEN_REQUEST_STATUSES = ['PENDING', 'APPROVED'] as const;

/**
 * Orders whose shop may be paid. While a refund is being decided or sent, the
 * shop's share is held, so money is not paid out and refunded at the same time.
 */
export const NO_OPEN_REQUEST: Prisma.OrderWhereInput = {
  OR: [
    { cancellation: { is: null } },
    { cancellation: { is: { status: { notIn: [...OPEN_REQUEST_STATUSES] } } } },
  ],
};

/** Nothing has been collected and nobody is on site, so stopping strands nothing. */
export const NOT_STARTED_STATUSES = ['PAID_UNASSIGNED', 'RIDER_ASSIGNED', 'SCHEDULED'];

export type CustomerRequestOption = 'CHANGE' | 'REPORT_PROBLEM' | null;

/**
 * What a customer can ask for: cancel or refund an order until we have their
 * items (or the team has started on site), or report a problem with a finished
 * one. In between there is no refund, as the Payment & Refund Terms say. One request per order, except that a request
 * declined while the order was in progress does not stop them reporting a
 * problem with the result.
 */
export function customerRequestOption(order: {
  status: string;
  paymentStatus: string;
  updatedAt: Date;
  cancellation?: { status: string; createdAt: Date } | null;
}): CustomerRequestOption {
  if (order.status === 'CANCELLED') return null;
  if (order.status !== 'COMPLETED') {
    const notStarted = order.status === 'PENDING' || NOT_STARTED_STATUSES.includes(order.status);
    return notStarted && !order.cancellation ? 'CHANGE' : null;
  }
  if (order.paymentStatus !== 'PAID') return null;
  const previous = order.cancellation;
  if (!previous) return 'REPORT_PROBLEM';
  return previous.status === 'DECLINED' && previous.createdAt < order.updatedAt
    ? 'REPORT_PROBLEM'
    : null;
}
