export type CustomerOrderStatus =
  'IN_PROGRESS' | 'DELIVERED' | 'COMPLETED' | 'CANCELLED' | 'UNKNOWN';

/** Customer-facing grouping only; never changes the stored operational status. */
export function getCustomerOrderStatus(status: string, serviceType?: string): CustomerOrderStatus {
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
    case 'COMPLETED':
      return serviceType?.toUpperCase() === 'FUMIGATION' ? 'COMPLETED' : 'DELIVERED';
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
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  UNKNOWN: 'Status unavailable',
};

/** Safe progress stage for the customer-facing illustration. */
export function getCustomerProgressStage(status: string): 'ORDER_PLACED' | 'IN_PROGRESS' | null {
  const normalized = status.toUpperCase();
  if (getCustomerOrderStatus(normalized) !== 'IN_PROGRESS') return null;
  return normalized === 'PENDING' || normalized === 'PAID_UNASSIGNED'
    ? 'ORDER_PLACED'
    : 'IN_PROGRESS';
}
