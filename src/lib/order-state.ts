export const ORDER_STATUSES = [
  'PENDING',
  'PAID_UNASSIGNED',
  'RIDER_ASSIGNED',
  'SCHEDULED',
  'PICKED_UP',
  'IN_CLEANING',
  'IN_PROGRESS',
  'OUT_FOR_DELIVERY',
  'COMPLETED',
  'CANCELLED',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

// Laundry fulfilment statuses: the order moves through a rider and a partner.
export const LAUNDRY_FULFILMENT_STATUSES = [
  'PICKED_UP',
  'IN_CLEANING',
  'OUT_FOR_DELIVERY',
] as const;

// On-site service statuses (fumigation, cleaning): a team visits the property,
// no rider or partner is ever involved.
export const ON_SITE_STATUSES = ['SCHEDULED', 'IN_PROGRESS'] as const;

const permittedTransitions: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: [],
  // A paid order forks by service type: laundry awaits a rider; on-site
  // services are scheduled for a team visit.
  // IN_CLEANING straight from payment is the drop-off route (the shop receives
  // the items itself). transitionPaidOrder refuses it for any other order.
  PAID_UNASSIGNED: ['RIDER_ASSIGNED', 'SCHEDULED', 'IN_CLEANING', 'CANCELLED'],
  RIDER_ASSIGNED: ['PICKED_UP', 'CANCELLED'],
  SCHEDULED: ['IN_PROGRESS', 'CANCELLED'],
  PICKED_UP: ['IN_CLEANING', 'CANCELLED'],
  IN_CLEANING: ['OUT_FOR_DELIVERY', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  OUT_FOR_DELIVERY: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export function isOrderStatus(value: string): value is OrderStatus {
  return (ORDER_STATUSES as readonly string[]).includes(value);
}

export function canTransitionOrder(from: string, to: string): boolean {
  return isOrderStatus(from) && isOrderStatus(to) && permittedTransitions[from].includes(to);
}

export function assertOrderTransition(from: string, to: string): asserts to is OrderStatus {
  if (!canTransitionOrder(from, to)) {
    throw new Error(`Invalid order transition: ${from} → ${to}`);
  }
}

/**
 * How long a partner has to accept an auto-routed laundry order. Routing
 * happens at pickup; a partner that does not answer in time has the order
 * re-routed to the next available shop.
 */
export const PARTNER_RESPONSE_WINDOW_MS = 3 * 60 * 60 * 1000; // 3 hours

/**
 * How long a rider has to accept a job offered to them, by an admin or
 * automatically. After that the job moves to the next rider.
 */
export const RIDER_RESPONSE_WINDOW_MS = 30 * 60 * 1000; // 30 minutes
