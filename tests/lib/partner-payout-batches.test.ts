import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  commission: {
    findMany: vi.fn(),
    updateMany: vi.fn(),
    groupBy: vi.fn(),
  },
  order: { findUnique: vi.fn(), findMany: vi.fn() },
  partnerPayoutBatch: {
    findUnique: vi.fn(),
    findUniqueOrThrow: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  partner: { findUnique: vi.fn(), findMany: vi.fn() },
  auditLog: { create: vi.fn() },
  $transaction: vi.fn(),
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
  buildPartnerBatch,
  businessDay,
  nextDayStart,
  reconcileOpenBatches,
  runEndOfDayPayouts,
  sendPartnerBatch,
  settlePartnerBatch,
} from '@/lib/partner-payouts';

const DAY = new Date('2026-12-07T17:00:00Z');

function batch(overrides: Record<string, unknown> = {}) {
  return {
    id: 'batch-1',
    partnerId: 'partner-1',
    batchDate: new Date('2026-12-07T00:00:00Z'),
    amountKobo: 700_000,
    orderCount: 3,
    status: 'PENDING',
    reference: null,
    transferCode: null,
    recipientCode: null,
    failureReason: null,
    paidAt: null,
    partner: {
      bankName: 'GTBank',
      bankCode: '058',
      accountNumber: '0123456789',
      accountName: 'SPARKLE WASH',
    },
    ...overrides,
  };
}

/** Every guarded write succeeds, and there is nothing left over from before. */
function useDefaultMocks() {
  db.commission.findMany.mockReset().mockResolvedValue([]);
  db.commission.updateMany
    .mockReset()
    .mockImplementation(async ({ where }) => ({ count: where.id?.in?.length ?? 1 }));
  db.partnerPayoutBatch.findMany.mockReset().mockResolvedValue([]);
  db.partnerPayoutBatch.updateMany.mockReset().mockResolvedValue({ count: 1 });
  db.$transaction.mockReset().mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
}

describe('end-of-day partner payout batches', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useDefaultMocks();
    db.auditLog.create.mockResolvedValue({});
    paystack.createTransferRecipient.mockResolvedValue({
      status: true,
      data: { recipient_code: 'RCP_1' },
    });
    paystack.initiateTransfer.mockResolvedValue({
      status: true,
      data: { status: 'success', reference: 'ref', transfer_code: 'TRF_1' },
    });
  });

  it('groups a day into one batch with the summed order total', async () => {
    db.partnerPayoutBatch.findUnique.mockResolvedValue(null);
    db.commission.findMany.mockResolvedValue([
      { id: 'c1', amountKobo: 425_000 },
      { id: 'c2', amountKobo: 340_000 },
    ]);
    db.partnerPayoutBatch.create.mockImplementation(async ({ data }) => batch(data));

    const result = await buildPartnerBatch('partner-1', DAY, 'admin-1');

    expect(result?.amountKobo).toBe(765_000);
    expect(result?.orderCount).toBe(2);
    expect(db.commission.updateMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['c1', 'c2'] },
        status: 'PENDING',
        batchId: null,
        payoutReference: null,
      },
      data: { batchId: 'batch-1' },
    });
  });

  it('only includes orders completed before the end of the billed day', async () => {
    db.partnerPayoutBatch.findUnique.mockResolvedValue(null);
    db.commission.findMany.mockResolvedValue([{ id: 'c1', amountKobo: 1000 }]);
    db.partnerPayoutBatch.create.mockImplementation(async ({ data }) => batch(data));

    await buildPartnerBatch('partner-1', DAY);

    const where = db.commission.findMany.mock.calls[0][0].where;
    expect(where.batchId).toBeNull();
    expect(where.status).toBe('PENDING');
    expect(where.order).toMatchObject({
      status: 'COMPLETED',
      updatedAt: { lt: new Date('2026-12-08T00:00:00Z') },
    });
  });

  it('does not build a second batch for the same partner and day', async () => {
    db.partnerPayoutBatch.findUnique.mockResolvedValue(batch());

    const result = await buildPartnerBatch('partner-1', DAY);

    expect(result?.id).toBe('batch-1');
    expect(db.commission.findMany).not.toHaveBeenCalled();
    expect(db.partnerPayoutBatch.create).not.toHaveBeenCalled();
  });

  it('returns null when the partner has nothing left to pay', async () => {
    db.partnerPayoutBatch.findUnique.mockResolvedValue(null);
    db.commission.findMany.mockResolvedValue([]);
    expect(await buildPartnerBatch('partner-1', DAY)).toBeNull();
  });

  it('sends exactly one transfer for the whole batch', async () => {
    db.partnerPayoutBatch.findUnique.mockResolvedValue(batch());
    db.partnerPayoutBatch.update.mockResolvedValue(batch({ status: 'PROCESSING' }));
    db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        partnerPayoutBatch: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: vi.fn().mockResolvedValue(batch({ status: 'PAID' })),
        },
        commission: { updateMany: vi.fn() },
        auditLog: { create: vi.fn() },
      })
    );

    const result = await sendPartnerBatch('batch-1', 'admin-1');

    expect(paystack.initiateTransfer).toHaveBeenCalledTimes(1);
    expect(paystack.initiateTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ amountKobo: 700_000, recipientCode: 'RCP_1' })
    );
    expect(result.state).toBe('paid');
  });

  it('verifies an existing reference rather than paying twice', async () => {
    db.partnerPayoutBatch.findUnique.mockResolvedValue(
      batch({ status: 'PROCESSING', reference: 'partner-batch-1' })
    );
    paystack.verifyTransfer.mockResolvedValue({
      status: true,
      data: { status: 'success', reference: 'partner-batch-1', transfer_code: 'TRF_9' },
    });
    db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        partnerPayoutBatch: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: vi.fn().mockResolvedValue(batch({ status: 'PAID' })),
        },
        commission: { updateMany: vi.fn() },
        auditLog: { create: vi.fn() },
      })
    );

    const result = await sendPartnerBatch('batch-1');

    expect(paystack.initiateTransfer).not.toHaveBeenCalled();
    expect(result.state).toBe('paid');
  });

  it('does not send money twice for an already-paid batch', async () => {
    db.partnerPayoutBatch.findUnique.mockResolvedValue(batch({ status: 'PAID' }));
    const result = await sendPartnerBatch('batch-1');
    expect(result.state).toBe('already-paid');
    expect(paystack.initiateTransfer).not.toHaveBeenCalled();
  });

  it('refuses to send when the partner has no bank details', async () => {
    db.partnerPayoutBatch.findUnique.mockResolvedValue(
      batch({ partner: { ...batch().partner, accountNumber: null } })
    );
    await expect(sendPartnerBatch('batch-1')).rejects.toMatchObject({ status: 409 });
    expect(paystack.initiateTransfer).not.toHaveBeenCalled();
  });

  it('marks the batch paid and every covered order with it in one transaction', async () => {
    const tx = {
      partnerPayoutBatch: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue(batch({ status: 'PAID', reference: 'ref' })),
      },
      commission: { updateMany: vi.fn().mockResolvedValue({ count: 3 }) },
      auditLog: { create: vi.fn() },
    };
    db.$transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));

    await settlePartnerBatch('batch-1', { reference: 'ref', transfer_code: 'TRF_1' });

    expect(tx.commission.updateMany).toHaveBeenCalledWith({
      where: { batchId: 'batch-1' },
      data: expect.objectContaining({ status: 'PAID' }),
    });
    // Unique per order: writing the shared reference here breaks the database.
    expect(tx.commission.updateMany.mock.calls[0][0].data).not.toHaveProperty('payoutReference');
  });

  it('creates a batch per partner and keeps going when one fails', async () => {
    db.commission.findMany.mockResolvedValueOnce([
      { partnerId: 'partner-1' },
      { partnerId: 'partner-2' },
    ]);
    db.partnerPayoutBatch.findUnique.mockImplementation(async ({ where }) => {
      if (where.id === 'batch-1') return batch();
      if (where.id === 'batch-2') return batch({ id: 'batch-2', partnerId: 'partner-2' });
      return where.partnerId_batchDate?.partnerId === 'partner-1'
        ? batch()
        : batch({ id: 'batch-2', partnerId: 'partner-2' });
    });
    // partner-1 fails to send, partner-2 succeeds.
    db.partnerPayoutBatch.update.mockResolvedValue(batch({ status: 'PROCESSING' }));
    db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        partnerPayoutBatch: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: vi.fn().mockResolvedValue(batch({ status: 'PAID' })),
        },
        commission: { updateMany: vi.fn() },
        auditLog: { create: vi.fn() },
      })
    );
    paystack.createTransferRecipient
      .mockRejectedValueOnce(new Error('Invalid account'))
      .mockResolvedValueOnce({ status: true, data: { recipient_code: 'RCP_2' } });

    const { result } = await runEndOfDayPayouts(DAY, 'admin-1');

    expect(result.failed).toBe(1);
    expect(result.paid).toBe(1);
  });

  it('settles batches still processing during reconciliation', async () => {
    db.partnerPayoutBatch.findMany.mockResolvedValue([{ id: 'batch-1', reference: 'ref' }]);
    paystack.verifyTransfer.mockResolvedValue({
      status: true,
      data: { status: 'success', reference: 'ref', transfer_code: 'TRF_1' },
    });
    db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        partnerPayoutBatch: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          findUniqueOrThrow: vi.fn().mockResolvedValue(batch({ status: 'PAID' })),
        },
        commission: { updateMany: vi.fn() },
        auditLog: { create: vi.fn() },
      })
    );

    const result = await reconcileOpenBatches();

    expect(result).toEqual({ checked: 1, settled: 1 });
  });

  it('says so when Paystack is holding a transfer for a confirmation code', async () => {
    db.partnerPayoutBatch.findUnique.mockResolvedValue(batch());
    db.commission.findMany.mockResolvedValue([{ id: 'c1', amountKobo: 700_000 }]);
    db.partnerPayoutBatch.update.mockResolvedValue(batch({ status: 'PROCESSING' }));
    paystack.initiateTransfer.mockResolvedValue({
      status: true,
      data: { status: 'otp', reference: 'ref', transfer_code: 'TRF_1' },
    });

    const result = await sendPartnerBatch('batch-1');

    expect(result.state).toBe('processing');
    expect(db.partnerPayoutBatch.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          failureReason: expect.stringContaining('confirmation code'),
        }),
      })
    );
  });

  it('keeps a transfer waiting for a code in progress, so it is never sent twice', async () => {
    db.partnerPayoutBatch.findMany.mockResolvedValue([{ id: 'batch-1', reference: 'ref' }]);
    paystack.verifyTransfer.mockResolvedValue({ status: true, data: { status: 'otp' } });

    expect(await reconcileOpenBatches()).toEqual({ checked: 1, settled: 0 });

    const { data } = db.partnerPayoutBatch.updateMany.mock.calls[0][0];
    expect(data).toEqual({ failureReason: expect.stringContaining('confirmation code') });
    expect(paystack.initiateTransfer).not.toHaveBeenCalled();
  });

  it('records who released the money when reconciliation settles a batch', async () => {
    db.partnerPayoutBatch.findMany.mockResolvedValue([{ id: 'batch-1', reference: 'ref' }]);
    paystack.verifyTransfer.mockResolvedValue({
      status: true,
      data: { status: 'success', reference: 'ref', transfer_code: 'TRF_1' },
    });
    const tx = {
      partnerPayoutBatch: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue(batch({ status: 'PAID' })),
      },
      commission: { updateMany: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    db.$transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));

    await reconcileOpenBatches('admin-1');

    // A batch normally leaves sendPartnerBatch still PROCESSING, so this is
    // the audit entry that accompanies the money actually being released.
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'PARTNER_BATCH_PAID',
        userId: 'admin-1',
      }),
    });
  });

  it('leaves the cron reconciliation unattributed', async () => {
    db.partnerPayoutBatch.findMany.mockResolvedValue([{ id: 'batch-1', reference: 'ref' }]);
    paystack.verifyTransfer.mockResolvedValue({
      status: true,
      data: { status: 'success', reference: 'ref', transfer_code: 'TRF_1' },
    });
    const tx = {
      partnerPayoutBatch: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue(batch({ status: 'PAID' })),
      },
      commission: { updateMany: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    db.$transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));

    await reconcileOpenBatches(null);

    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'PARTNER_BATCH_PAID', userId: null }),
    });
  });

  it('credits the admin when the transfer settles synchronously', async () => {
    db.partnerPayoutBatch.findUnique.mockResolvedValue(batch());
    db.partnerPayoutBatch.update.mockResolvedValue(batch({ status: 'PROCESSING' }));
    paystack.createTransferRecipient.mockResolvedValue({
      status: true,
      data: { recipient_code: 'RCP_1' },
    });
    paystack.initiateTransfer.mockResolvedValue({
      status: true,
      data: { status: 'success', reference: 'ref', transfer_code: 'TRF_1' },
    });
    const tx = {
      partnerPayoutBatch: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue(batch({ status: 'PAID' })),
      },
      commission: { updateMany: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    db.$transaction.mockImplementation(async (fn: (t: typeof tx) => unknown) => fn(tx));

    await sendPartnerBatch('batch-1', 'admin-1');

    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'PARTNER_BATCH_PAID',
        userId: 'admin-1',
      }),
    });
  });

  it('uses a UTC day boundary', () => {
    expect(businessDay(new Date('2026-12-07T23:59:00Z')).toISOString()).toBe(
      '2026-12-07T00:00:00.000Z'
    );
    expect(businessDay(new Date('2026-12-08T00:01:00Z')).toISOString()).toBe(
      '2026-12-08T00:00:00.000Z'
    );
  });
});

describe('the payout window covers every day up to the run date', () => {
  beforeEach(useDefaultMocks);

  it('has no lower bound, so earlier days stay in range', async () => {
    db.partnerPayoutBatch.findUnique.mockResolvedValue(null);
    db.commission.findMany.mockResolvedValue([{ id: 'c1', amountKobo: 1000 }]);
    db.partnerPayoutBatch.create.mockImplementation(async ({ data }) => batch(data));

    await buildPartnerBatch('partner-1', DAY);

    const where = db.commission.findMany.mock.calls[0][0].where;
    // The window is "completed before the end of DAY", with no lower bound.
    // This was already true before nextDayStart(); the test exists so a lower
    // bound can never be added silently.
    expect(where.order.updatedAt.gte).toBeUndefined();
    expect(where.order.updatedAt.lt).toEqual(new Date('2026-12-08T00:00:00Z'));
  });

  it('selects a partner whose only work is from an earlier day', async () => {
    db.commission.findMany
      .mockResolvedValueOnce([{ partnerId: 'partner-1' }])
      .mockResolvedValueOnce([]) // no single-order transfers left over
      .mockResolvedValueOnce([{ id: 'c1', amountKobo: 1000 }]);
    db.partnerPayoutBatch.findUnique.mockResolvedValueOnce(null).mockResolvedValue(batch());
    db.partnerPayoutBatch.create.mockImplementation(async ({ data }) => batch(data));
    db.partnerPayoutBatch.update.mockResolvedValue(batch({ status: 'PROCESSING' }));
    paystack.createTransferRecipient.mockResolvedValue({
      status: true,
      data: { recipient_code: 'RCP_1' },
    });
    paystack.initiateTransfer.mockResolvedValue({
      status: true,
      data: { reference: 'ref', transfer_code: 'TRF_1', status: 'pending' },
    });

    const { result } = await runEndOfDayPayouts(DAY, 'admin-1');

    // The partner-selection query must use the same open-ended window.
    const where = db.commission.findMany.mock.calls[0][0].where;
    expect(where.order.updatedAt.lt).toEqual(new Date('2026-12-08T00:00:00Z'));
    expect(result.created).toBe(1);
  });

  it('computes the window end from the day being settled', () => {
    // nextDayStart() is a readability rename: batchDate + 24h already meant
    // exactly this. Asserted so the two can never drift apart.
    expect(nextDayStart(new Date('2026-12-07T17:00:00Z')).toISOString()).toBe(
      '2026-12-08T00:00:00.000Z'
    );
    // Settling a past day must not reach forward into later days.
    expect(nextDayStart(new Date('2026-09-22T00:00:00Z')).toISOString()).toBe(
      '2026-09-23T00:00:00.000Z'
    );
  });
});

describe('POST /api/cron/partner-payouts', () => {
  const SECRET = 'cron-test-secret';

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    process.env.CRON_SECRET = SECRET;
    db.commission.findMany.mockResolvedValue([]);
    db.partnerPayoutBatch.findMany.mockResolvedValue([]);
  });

  function cronRequest(headers: Record<string, string>) {
    return new NextRequest('http://localhost/api/cron/partner-payouts', {
      method: 'POST',
      headers,
    });
  }

  it('rejects requests without the secret or an admin session', async () => {
    const { POST } = await import('@/app/api/cron/partner-payouts/route');
    expect((await POST(cronRequest({}))).status).toBe(401);
  });

  it('runs for schedulers presenting the secret', async () => {
    const { POST } = await import('@/app/api/cron/partner-payouts/route');
    const response = await POST(cronRequest({ 'x-cron-secret': SECRET }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ created: 0, paid: 0 });
  });

  it('settles a specific day when one is given, for re-running a bad night', async () => {
    const { POST } = await import('@/app/api/cron/partner-payouts/route');
    const response = await POST(
      new NextRequest('http://localhost/api/cron/partner-payouts', {
        method: 'POST',
        headers: { 'x-cron-secret': SECRET, 'content-type': 'application/json' },
        body: JSON.stringify({ day: '2026-12-08' }),
      })
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ batchDate: '2026-12-08' });
  });

  it('rejects a malformed day instead of silently settling tonight', async () => {
    const { POST } = await import('@/app/api/cron/partner-payouts/route');
    const response = await POST(
      new NextRequest('http://localhost/api/cron/partner-payouts', {
        method: 'POST',
        headers: { 'x-cron-secret': SECRET, 'content-type': 'application/json' },
        body: JSON.stringify({ day: '8th December' }),
      })
    );
    expect(response.status).toBe(400);
  });

  it('accepts an admin session without the secret', async () => {
    const { POST } = await import('@/app/api/cron/partner-payouts/route');
    const response = await POST(cronRequest({ 'x-user-role': 'ADMIN' }));
    expect(response.status).toBe(200);
  });
});
