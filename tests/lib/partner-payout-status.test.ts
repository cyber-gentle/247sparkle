import { describe, expect, it } from 'vitest';
import { partnerPayoutDueKobo } from '@/lib/partner-payout-status';

function order(status: string, commissions: unknown[] | null = []) {
  return { status, commissions: commissions as never };
}

describe('partnerPayoutDueKobo', () => {
  it('offers payment for a completed order with an unpaid earning', () => {
    expect(
      partnerPayoutDueKobo(
        order('COMPLETED', [{ partnerId: 'p-1', amountKobo: 455000, status: 'PENDING' }])
      )
    ).toBe(455000);
  });

  it('never offers payment twice once the earning is PAID', () => {
    expect(
      partnerPayoutDueKobo(
        order('COMPLETED', [
          { partnerId: 'p-1', amountKobo: 455000, status: 'PAID', paidAt: '2026-12-06T10:00:00Z' },
        ])
      )
    ).toBeNull();
  });

  it('does not offer payment before the order is completed', () => {
    for (const status of ['PICKED_UP', 'IN_CLEANING', 'OUT_FOR_DELIVERY', 'CANCELLED']) {
      expect(
        partnerPayoutDueKobo(
          order(status, [{ partnerId: 'p-1', amountKobo: 455000, status: 'PENDING' }])
        )
      ).toBeNull();
    }
  });

  it('ignores a payout already marked paid even if the status lags', () => {
    expect(
      partnerPayoutDueKobo(
        order('COMPLETED', [
          {
            partnerId: 'p-1',
            amountKobo: 455000,
            status: 'PENDING',
            paidAt: '2026-12-06T10:00:00Z',
          },
        ])
      )
    ).toBeNull();
  });

  it('has nothing to offer when there is no partner earning at all', () => {
    expect(partnerPayoutDueKobo(order('COMPLETED', []))).toBeNull();
    expect(partnerPayoutDueKobo(order('COMPLETED', null))).toBeNull();
    expect(partnerPayoutDueKobo(order('COMPLETED'))).toBeNull();
  });

  it('leaves an order in a payout batch to that batch', () => {
    expect(
      partnerPayoutDueKobo(
        order('COMPLETED', [
          { partnerId: 'p-1', amountKobo: 455000, status: 'PENDING', batchId: 'batch-1' },
        ])
      )
    ).toBeNull();
  });

  it('ignores a zero-value ledger row', () => {
    expect(
      partnerPayoutDueKobo(
        order('COMPLETED', [{ partnerId: 'p-1', amountKobo: 0, status: 'PENDING' }])
      )
    ).toBeNull();
  });
});
