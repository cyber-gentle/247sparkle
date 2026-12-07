import { describe, expect, it } from 'vitest';
import { CUSTOMER_ORDER_STATUS_LABELS, getCustomerOrderStatus } from '@/lib/customer-order-status';

describe('customer-visible order status', () => {
  it.each([
    'PENDING',
    'PAID_UNASSIGNED',
    'RIDER_ASSIGNED',
    'PICKED_UP',
    'IN_CLEANING',
    'SCHEDULED',
    'IN_PROGRESS',
    'OUT_FOR_DELIVERY',
  ])('groups internal status %s as in progress', (status) =>
    expect(getCustomerOrderStatus(status, 'LAUNDRY')).toBe('IN_PROGRESS')
  );
  it('does not claim a completed fumigation was delivered', () => {
    expect(getCustomerOrderStatus('COMPLETED', 'LAUNDRY')).toBe('DELIVERED');
    expect(getCustomerOrderStatus('COMPLETED', 'FUMIGATION')).toBe('COMPLETED');
  });
  it('handles cancellation and unexpected statuses honestly', () => {
    expect(getCustomerOrderStatus('CANCELLED')).toBe('CANCELLED');
    expect(getCustomerOrderStatus('something-new')).toBe('UNKNOWN');
    expect(CUSTOMER_ORDER_STATUS_LABELS.UNKNOWN).toBe('Status unavailable');
  });
});
