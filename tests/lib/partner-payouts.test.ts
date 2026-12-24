import { beforeEach, describe, expect, it, vi } from 'vitest';
import { partnerPayoutFromOrder } from '@/lib/commission-rates';

const db = vi.hoisted(() => ({
  order: { findUnique: vi.fn() },
  commission: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  auditLog: { create: vi.fn() },
}));
const paystack = vi.hoisted(() => ({
  createTransferRecipient: vi.fn(),
  initiateTransfer: vi.fn(),
  verifyTransfer: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/paystack', () => ({
  createTransferRecipient: paystack.createTransferRecipient,
  initiateTransfer: paystack.initiateTransfer,
  verifyTransfer: paystack.verifyTransfer,
}));

import {
  ensurePartnerPayoutRecord,
  initiatePartnerPayout,
  reconcilePartnerPayout,
} from '@/lib/partner-payouts';

const ORDER_KOBO = 500_000; // ₦5,000 order
const PAYOUT_KOBO = partnerPayoutFromOrder(ORDER_KOBO, 5000);

function completedOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: 'order-1',
    status: 'COMPLETED',
    partnerId: 'partner-1',
    totalAmount: 5000,
    totalKobo: ORDER_KOBO,
    partner: {
      id: 'partner-1',
      bankName: 'GTBank',
      bankCode: '058',
      accountNumber: '0123456789',
      accountName: 'SPARKLE WASH',
      approvalStatus: 'APPROVED',
    },
    ...overrides,
  };
}

function payoutRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 'payout-1',
    orderId: 'order-1',
    partnerId: 'partner-1',
    amountKobo: PAYOUT_KOBO,
    amount: PAYOUT_KOBO / 100,
    status: 'PENDING',
    payoutReference: null,
    payoutRecipientCode: null,
    payoutTransferCode: null,
    payoutFailureReason: null,
    paidAt: null,
    ...overrides,
  };
}

describe('partner payout ledger', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    paystack.createTransferRecipient.mockResolvedValue({
      status: true,
      data: { recipient_code: 'RCP_1' },
    });
    paystack.initiateTransfer.mockResolvedValue({
      status: true,
      data: { status: 'success', reference: 'ref', transfer_code: 'TRF_1' },
    });
    db.commission.findUnique.mockReset();
    db.commission.update.mockReset();
    db.commission.updateMany.mockReset().mockResolvedValue({ count: 1 });
    db.commission.update.mockImplementation(async ({ data }) => payoutRecord(data));
    db.auditLog.create.mockResolvedValue({});
  });

  describe('ensurePartnerPayoutRecord', () => {
    it('creates a PENDING record for a completed partnered order', async () => {
      db.order.findUnique.mockResolvedValue(completedOrder());
      db.commission.findUnique.mockResolvedValueOnce(null);
      db.commission.create.mockResolvedValue(payoutRecord());

      const record = await ensurePartnerPayoutRecord('order-1', 'admin-1');

      expect(record?.status).toBe('PENDING');
      expect(db.commission.create.mock.calls[0][0].data).toMatchObject({
        orderId: 'order-1',
        partnerId: 'partner-1',
        amountKobo: PAYOUT_KOBO,
        status: 'PENDING',
      });
    });

    it('does not create a record for orders that are not completed', async () => {
      db.order.findUnique.mockResolvedValue(completedOrder({ status: 'OUT_FOR_DELIVERY' }));
      expect(await ensurePartnerPayoutRecord('order-1')).toBeNull();
      expect(db.commission.create).not.toHaveBeenCalled();
    });

    it('is idempotent — returns the existing record untouched', async () => {
      db.order.findUnique.mockResolvedValue(completedOrder());
      db.commission.findUnique.mockResolvedValueOnce(payoutRecord({ status: 'PAID' }));

      const record = await ensurePartnerPayoutRecord('order-1');

      expect(record?.status).toBe('PAID');
      expect(db.commission.create).not.toHaveBeenCalled();
    });
  });

  describe('initiatePartnerPayout', () => {
    beforeEach(() => {
      db.order.findUnique.mockResolvedValue(completedOrder());
    });

    it('refuses to pay an order that is not delivered', async () => {
      db.order.findUnique.mockResolvedValue(completedOrder({ status: 'IN_CLEANING' }));
      await expect(initiatePartnerPayout('order-1', 'admin-1')).rejects.toMatchObject({
        status: 409,
      });
      expect(paystack.initiateTransfer).not.toHaveBeenCalled();
    });

    it('refuses to pay when the partner has no bank details', async () => {
      db.order.findUnique.mockResolvedValue(
        completedOrder({ partner: { ...completedOrder().partner, accountNumber: null } })
      );
      await expect(initiatePartnerPayout('order-1', 'admin-1')).rejects.toMatchObject({
        status: 409,
      });
      expect(paystack.initiateTransfer).not.toHaveBeenCalled();
    });

    it('never pays twice — an already PAID record is returned as-is', async () => {
      db.commission.findUnique
        .mockResolvedValueOnce(payoutRecord({ status: 'PAID' })) // ensurePartnerPayoutRecord
        .mockResolvedValueOnce(payoutRecord({ status: 'PAID' }));

      const result = await initiatePartnerPayout('order-1', 'admin-1');

      expect(result.state).toBe('already-paid');
      expect(paystack.initiateTransfer).not.toHaveBeenCalled();
    });

    it('verifies an existing reference instead of sending a second transfer', async () => {
      db.commission.findUnique
        .mockResolvedValueOnce(payoutRecord({ payoutReference: 'partner-payout-1' }))
        .mockResolvedValueOnce(payoutRecord({ payoutReference: 'partner-payout-1' }));
      paystack.verifyTransfer.mockResolvedValue({
        status: true,
        data: { status: 'success', reference: 'partner-payout-1', transfer_code: 'TRF_9' },
      });

      const result = await initiatePartnerPayout('order-1', 'admin-1');

      expect(paystack.initiateTransfer).not.toHaveBeenCalled();
      expect(result.state).toBe('paid');
      expect(db.commission.update.mock.calls[0][0].data).toMatchObject({
        status: 'PAID',
        payoutTransferCode: 'TRF_9',
      });
    });

    it('sends the transfer and only marks PAID when Paystack succeeds', async () => {
      db.commission.findUnique
        .mockResolvedValueOnce(payoutRecord())
        .mockResolvedValueOnce(payoutRecord());
      db.commission.create.mockResolvedValue(payoutRecord());

      const result = await initiatePartnerPayout('order-1', 'admin-1');

      expect(paystack.createTransferRecipient).toHaveBeenCalledWith({
        accountNumber: '0123456789',
        bankCode: '058',
        accountName: 'SPARKLE WASH',
      });
      expect(paystack.initiateTransfer).toHaveBeenCalledWith(
        expect.objectContaining({ amountKobo: PAYOUT_KOBO, recipientCode: 'RCP_1' })
      );
      expect(result.state).toBe('paid');
      const finalUpdate = db.commission.update.mock.calls.at(-1)![0];
      expect(finalUpdate.data).toMatchObject({ status: 'PAID' });
      expect(finalUpdate.data.paidAt).toBeInstanceOf(Date);
    });

    it('leaves the record unpaid when Paystack reports the transfer as pending', async () => {
      db.commission.findUnique
        .mockResolvedValueOnce(payoutRecord())
        .mockResolvedValueOnce(payoutRecord());
      db.commission.create.mockResolvedValue(payoutRecord());
      paystack.initiateTransfer.mockResolvedValue({
        status: true,
        data: { status: 'pending', reference: 'ref', transfer_code: 'TRF_2' },
      });

      const result = await initiatePartnerPayout('order-1', 'admin-1');

      expect(result.state).toBe('processing');
      expect(db.commission.update.mock.calls.some((c) => c[0].data.status === 'PAID')).toBe(false);
    });

    it('records a failure reason and preserves the reserved reference on error', async () => {
      db.commission.findUnique
        .mockResolvedValueOnce(payoutRecord())
        .mockResolvedValueOnce(payoutRecord());
      db.commission.create.mockResolvedValue(payoutRecord());
      paystack.initiateTransfer.mockRejectedValue(new Error('Insufficient balance'));

      await expect(initiatePartnerPayout('order-1', 'admin-1')).rejects.toMatchObject({
        status: 502,
      });
      const last = db.commission.updateMany.mock.calls.at(-1)![0];
      expect(last.data).not.toHaveProperty('payoutReference');
      expect(last.data.payoutFailureReason).toContain('Insufficient balance');
      expect(last.data).not.toHaveProperty('status', 'PAID');
    });
  });

  describe('reconcilePartnerPayout', () => {
    it('marks paid only on a successful transfer', async () => {
      db.commission.findFirst.mockResolvedValue(payoutRecord({ payoutReference: 'ref' }));
      paystack.verifyTransfer.mockResolvedValue({
        status: true,
        data: { status: 'success', reference: 'ref', transfer_code: 'TRF_3' },
      });

      await reconcilePartnerPayout('order-1');

      expect(db.commission.update.mock.calls[0][0].data.status).toBe('PAID');
    });

    it('leaves pending transfers pending', async () => {
      db.commission.findFirst.mockResolvedValue(payoutRecord({ payoutReference: 'ref' }));
      paystack.verifyTransfer.mockResolvedValue({
        status: true,
        data: { status: 'pending', reference: 'ref', transfer_code: 'TRF_3' },
      });

      await reconcilePartnerPayout('order-1');

      expect(db.commission.update).not.toHaveBeenCalled();
    });
  });
});
