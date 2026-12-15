export type CustomerOrderStatus =
  'IN_PROGRESS' | 'DELIVERED' | 'COLLECTED' | 'COMPLETED' | 'CANCELLED' | 'UNKNOWN';

/** Customer-facing grouping only; never changes the stored operational status. */
export function getCustomerOrderStatus(
  status: string,
  serviceType?: string,
  pickupOption?: string | null
): CustomerOrderStatus {
  switch (status.toUpperCase()) {
    case 'PENDING':
    case 'PAID_UNASSIGNED':
    case 'RIDER_ASSIGNED':
    case 'PICKED_UP':
    case 'IN_CLEANING':
    case 'SCHEDULED':
    case 'IN_PROGRESS':
    case 'OUT_FOR_DELIVERY':
      return 'IN_PROGRESS';
    case 'DELIVERED':
      return 'DELIVERED';
    // Already grouped: the list API sends this for a drop-off order, and the
    // pages run the value through here again.
    case 'COLLECTED':
      return 'COLLECTED';
    case 'COMPLETED':
      if (serviceType?.toUpperCase() === 'FUMIGATION') return 'COMPLETED';
      // A drop-off customer took their own items back; nothing was delivered.
      return pickupOption === 'PARTNER_DROPOFF' ? 'COLLECTED' : 'DELIVERED';
    case 'CANCELLED':
    case 'CANCELED':
      return 'CANCELLED';
    default:
      return 'UNKNOWN';
  }
}

export const CUSTOMER_ORDER_STATUS_LABELS: Record<CustomerOrderStatus, string> = {
  IN_PROGRESS: 'In progress',
  DELIVERED: 'Delivered',
  COLLECTED: 'Collected',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  UNKNOWN: 'Status unavailable',
};

/**
 * Where a drop-off order is, in words the customer acts on. Drop-off has a
 * step a rider order does not: the items are ready and the customer has to
 * go and get them, so "In progress" would leave them waiting for an email.
 *
 * Deliberately not the internal status: a customer is told what to do next,
 * not how the platform routed the order.
 */
export type DropoffStage = 'AWAITING_DROPOFF' | 'RECEIVED' | 'READY_TO_COLLECT' | 'COLLECTED';

export const DROPOFF_STAGES: readonly DropoffStage[] = [
  'AWAITING_DROPOFF',
  'RECEIVED',
  'READY_TO_COLLECT',
  'COLLECTED',
];

export function getDropoffStage(status: string): DropoffStage | null {
  switch (status.toUpperCase()) {
    // Paid or still waiting to pay: the customer's next move is to bring the
    // items, so it sits on the first step either way.
    case 'PENDING':
    case 'PAID_UNASSIGNED':
      return 'AWAITING_DROPOFF';
    case 'IN_CLEANING':
      return 'RECEIVED';
    case 'OUT_FOR_DELIVERY':
      return 'READY_TO_COLLECT';
    case 'COMPLETED':
      return 'COLLECTED';
    // Cancelled, or a status a drop-off order does not pass through.
    default:
      return null;
  }
}

/** Safe progress stage for the customer-facing illustration. */
export function getCustomerProgressStage(status: string): 'ORDER_PLACED' | 'IN_PROGRESS' | null {
  const normalized = status.toUpperCase();
  if (getCustomerOrderStatus(normalized) !== 'IN_PROGRESS') return null;
  return normalized === 'PENDING' || normalized === 'PAID_UNASSIGNED'
    ? 'ORDER_PLACED'
    : 'IN_PROGRESS';
}
