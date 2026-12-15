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

  describe('drop-off orders', () => {
    it('says a finished drop-off was collected, because nothing was delivered', () => {
      expect(getCustomerOrderStatus('COMPLETED', 'LAUNDRY', 'PARTNER_DROPOFF')).toBe('COLLECTED');
      expect(CUSTOMER_ORDER_STATUS_LABELS.COLLECTED).toBe('Collected');
    });

    it('keeps "Delivered" for every order a rider brought back', () => {
      expect(getCustomerOrderStatus('COMPLETED', 'LAUNDRY', 'HOME_PICKUP')).toBe('DELIVERED');
      expect(getCustomerOrderStatus('COMPLETED', 'LAUNDRY', null)).toBe('DELIVERED');
      expect(getCustomerOrderStatus('COMPLETED', 'LAUNDRY')).toBe('DELIVERED');
    });

    it('does not turn a finished service visit into a collection', () => {
      expect(getCustomerOrderStatus('COMPLETED', 'FUMIGATION', 'PARTNER_DROPOFF')).toBe(
        'COMPLETED'
      );
    });

    it('survives the pages feeding an already-grouped value back in', () => {
      expect(getCustomerOrderStatus('COLLECTED', 'LAUNDRY')).toBe('COLLECTED');
      expect(getCustomerOrderStatus('collected', 'LAUNDRY')).toBe('COLLECTED');
    });

    it('does not change how an order in progress is grouped', () => {
      expect(getCustomerOrderStatus('OUT_FOR_DELIVERY', 'LAUNDRY', 'PARTNER_DROPOFF')).toBe(
        'IN_PROGRESS'
      );
    });
  });
});
