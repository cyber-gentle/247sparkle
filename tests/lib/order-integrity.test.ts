import { beforeEach, describe, expect, it, vi } from 'vitest';

const database = vi.hoisted(() => ({
  $transaction: vi.fn(),
  order: {
    findUnique: vi.fn(),
  },
}));

const alerts = vi.hoisted(() => ({ raiseAdminAttention: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: database }));
vi.mock('@/lib/admin-alerts', () => alerts);

import {
  assignRiderToPaidOrder,
  confirmOrderPayment,
  transitionPaidOrder,
} from '../../src/lib/order-integrity';
import { RIDER_COMMISSION_KOBO } from '../../src/lib/commission-rates';
import { koboToNaira } from '../../src/lib/money';

// transitionPaidOrder now reads the order's serviceType first (to enforce the
// laundry vs on-site fulfilment tracks), before running the guarded update.
const SERVICE_TYPE_LAUNDRY = { id: 'order-1', serviceType: 'LAUNDRY' };
const SERVICE_TYPE_FUMIGATION = { id: 'order-1', serviceType: 'FUMIGATION' };

type TransactionMock = {
  paymentEvent: { findUnique: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn> };
  order: { updateMany: ReturnType<typeof vi.fn>; findUnique: ReturnType<typeof vi.fn> };
  commission: {
    upsert: ReturnType<typeof vi.fn>;
    findUnique?: ReturnType<typeof vi.fn>;
    create?: ReturnType<typeof vi.fn>;
  };
  auditLog: { create: ReturnType<typeof vi.fn> };
  rider?: { update: ReturnType<typeof vi.fn> };
  [key: string]: unknown;
};

function createTransaction(overrides: Record<string, unknown> = {}): TransactionMock {
  return {
    paymentEvent: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'event-1' }),
    },
    order: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUnique: vi.fn().mockResolvedValue({
        id: 'order-1',
        totalKobo: 125075,
        paymentStatus: 'PAID',
        status: 'PAID_UNASSIGNED',
        customer: {},
      }),
    },
    commission: {
      upsert: vi.fn().mockResolvedValue({ id: 'commission-1' }),
    },
    auditLog: {
      create: vi.fn().mockResolvedValue({ id: 'audit-1' }),
    },
    rider: {
      update: vi.fn().mockResolvedValue({ id: 'rider-1' }),
    },
    ...overrides,
  };
}
describe('Phase 2 order integrity service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('treats an already-recorded payment event as an idempotent replay', async () => {
    const tx = createTransaction({
      paymentEvent: { findUnique: vi.fn().mockResolvedValue({ id: 'event-1' }), create: vi.fn() },
    });
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    const result = await confirmOrderPayment(
      { id: 'order-1', totalKobo: 125075 },
      {
        reference: 'payment-reference',
        amountKobo: 125075,
        status: 'success',
        currency: 'NGN',
        eventType: 'charge.success',
      }
    );

    expect(result).toMatchObject({ ok: true, alreadyProcessed: true });
    expect(tx.paymentEvent.create).not.toHaveBeenCalled();
    expect(tx.order.updateMany).not.toHaveBeenCalled();
  });

  it('records and confirms an exact successful NGN payment only once', async () => {
    const tx = createTransaction();
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    const result = await confirmOrderPayment(
      { id: 'order-1', totalKobo: 125075 },
      {
        reference: 'payment-reference',
        amountKobo: 125075,
        status: 'success',
        currency: 'NGN',
        eventType: 'verification',
      }
    );

    expect(result).toMatchObject({ ok: true, alreadyProcessed: false });
    expect(tx.paymentEvent.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          reference: 'payment-reference',
          eventType: 'verification',
          orderId: 'order-1',
        }),
      })
    );
    expect(tx.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'order-1', paymentStatus: { not: 'PAID' }, status: { not: 'CANCELLED' } },
      })
    );
  });

  it.each([
    ['failed', 125075, 'NGN', 'NOT_SUCCESS'],
    ['success', 125074, 'NGN', 'AMOUNT_MISMATCH'],
    ['success', 125075, 'USD', 'CURRENCY_MISMATCH'],
  ] as const)(
    'rejects %s payments with %s before opening a transaction',
    async (status, amountKobo, currency, reason) => {
      const result = await confirmOrderPayment(
        { id: 'order-1', totalKobo: 125075 },
        {
          reference: 'payment-reference',
          amountKobo,
          status,
          currency,
          eventType: 'verification',
        }
      );

      expect(result).toEqual({ ok: false, reason });
      expect(database.$transaction).not.toHaveBeenCalled();
    }
  );

  it('allows exactly one rider to atomically claim the same paid order', async () => {
    const tx = createTransaction();
    tx.order.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    const [firstAttempt, secondAttempt] = await Promise.all([
      assignRiderToPaidOrder({
        orderId: 'order-1',
        riderId: 'rider-a',
        actorUserId: 'user-a',
        accepted: true,
      }),
      assignRiderToPaidOrder({
        orderId: 'order-1',
        riderId: 'rider-b',
        actorUserId: 'user-b',
        accepted: true,
      }),
    ]);

    expect([firstAttempt, secondAttempt].filter(Boolean)).toHaveLength(1);
    expect(tx.commission.upsert).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('offers rather than commits when an admin or the system assigns a rider', async () => {
    const tx = createTransaction();
    tx.order.updateMany.mockResolvedValue({ count: 1 });
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );
    const now = new Date('2026-12-14T10:00:00Z');

    await assignRiderToPaidOrder({
      orderId: 'order-1',
      riderId: 'rider-a',
      actorUserId: 'admin-1',
      now,
    });

    const data = tx.order.updateMany.mock.calls[0][0].data;
    expect(data).toMatchObject({ riderId: 'rider-a', riderAcceptedAt: null });
    // thirty minutes to answer
    expect(data.riderResponseDueAt).toEqual(new Date('2026-12-14T10:30:00Z'));
    // nothing is promised to a rider who has not agreed
    expect(tx.commission.upsert).not.toHaveBeenCalled();
    expect(tx.rider?.update).not.toHaveBeenCalled();
    expect(tx.auditLog.create.mock.calls[0][0].data.action).toBe('RIDER_OFFERED_JOB');
  });

  it('commits at once when the rider claims the job themselves', async () => {
    const tx = createTransaction();
    tx.order.updateMany.mockResolvedValue({ count: 1 });
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    await assignRiderToPaidOrder({
      orderId: 'order-1',
      riderId: 'rider-a',
      actorUserId: 'user-a',
      accepted: true,
    });

    const data = tx.order.updateMany.mock.calls[0][0].data;
    expect(data.riderAcceptedAt).toBeInstanceOf(Date);
    expect(data.riderResponseDueAt).toBeNull();
    expect(tx.commission.upsert).toHaveBeenCalledTimes(1);
  });
});

describe('Partner auto-routing on pickup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // A transaction whose order.findUnique responds appropriately for a
  // PICKED_UP transition: the final call returns the updated order.
  function createPickupTransaction({
    availablePartners = [{ id: 'partner-1', _count: { assignedOrders: 0 } }],
    routeCount = 1,
  }: {
    availablePartners?: Array<{ id: string; _count: { assignedOrders: number } }>;
    routeCount?: number;
  } = {}): TransactionMock & {
    partner: { findMany: ReturnType<typeof vi.fn> };
    order: { updateMany: ReturnType<typeof vi.fn>; findUnique: ReturnType<typeof vi.fn> };
  } {
    return createTransaction({
      partner: {
        findMany: vi.fn().mockResolvedValue(availablePartners),
      },
      order: {
        updateMany: vi
          .fn()
          .mockResolvedValueOnce({ count: 1 }) // guarded status transition
          .mockResolvedValueOnce({ count: routeCount }), // guarded partner routing
        findUnique: vi
          .fn()
          // First call: serviceType lookup (track enforcement).
          .mockResolvedValueOnce(SERVICE_TYPE_LAUNDRY)
          .mockResolvedValue({ id: 'order-1', status: 'PICKED_UP', partnerId: 'partner-1' }),
      },
    }) as TransactionMock & {
      partner: { findMany: ReturnType<typeof vi.fn> };
    };
  }

  it('tells the admins when a picked-up order has no shop to go to', async () => {
    const tx = createPickupTransaction({ availablePartners: [] });
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'RIDER_ASSIGNED',
      nextStatus: 'PICKED_UP',
      actorUserId: 'user-rider',
    });

    expect(alerts.raiseAdminAttention).toHaveBeenCalledWith('order-1', 'NO_PARTNER_AVAILABLE');
  });

  it('does not alert the admins when the order was routed to a shop', async () => {
    const tx = createPickupTransaction();
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'RIDER_ASSIGNED',
      nextStatus: 'PICKED_UP',
      actorUserId: 'user-rider',
    });

    expect(alerts.raiseAdminAttention).not.toHaveBeenCalled();
  });

  it('routes a picked-up order to the partner with fewest active orders', async () => {
    const tx = createPickupTransaction();
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    const result = await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'RIDER_ASSIGNED',
      nextStatus: 'PICKED_UP',
      actorUserId: 'user-rider',
    });

    expect(result).toMatchObject({ id: 'order-1', status: 'PICKED_UP' });
    // Queries APPROVED + AVAILABLE partners only.
    expect(tx.partner.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { approvalStatus: 'APPROVED', workloadStatus: 'AVAILABLE' },
      })
    );
    // Routing is guarded on partnerId: null.
    expect(tx.order.updateMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: { id: 'order-1', partnerId: null, status: { in: ['PAID_UNASSIGNED', 'PICKED_UP'] } },
      })
    );
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'PARTNER_AUTO_ASSIGNED' }),
      })
    );
  });

  it('picks the partner with fewer active orders when several are available', async () => {
    const tx = createPickupTransaction({
      availablePartners: [
        { id: 'partner-a', _count: { assignedOrders: 3 } },
        { id: 'partner-b', _count: { assignedOrders: 1 } },
        { id: 'partner-c', _count: { assignedOrders: 5 } },
      ],
    });
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'RIDER_ASSIGNED',
      nextStatus: 'PICKED_UP',
      actorUserId: 'user-rider',
    });

    const routingCall = tx.order.updateMany.mock.calls[1][0];
    expect(routingCall.data).toMatchObject({ partnerId: 'partner-b' });
    // The routed partner gets a response window; acceptance is still pending.
    expect(routingCall.data.partnerResponseDueAt).toBeInstanceOf(Date);
    expect(routingCall.data.partnerAcceptedAt).toBeNull();
  });

  it('leaves the order unrouted when no partner is available', async () => {
    const tx = createPickupTransaction({ availablePartners: [] });
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    const result = await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'RIDER_ASSIGNED',
      nextStatus: 'PICKED_UP',
      actorUserId: 'user-rider',
    });

    expect(result).toMatchObject({ status: 'PICKED_UP' });
    // No second (routing) updateMany, no auto-assign audit entry.
    expect(tx.order.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1); // status change only
  });

  it('does not overwrite a manual routing that landed first', async () => {
    const tx = createPickupTransaction({ routeCount: 0 });
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'RIDER_ASSIGNED',
      nextStatus: 'PICKED_UP',
      actorUserId: 'user-rider',
    });

    // Routing attempt lost the race → no PARTNER_AUTO_ASSIGNED audit log.
    expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  });

  it('does not route orders on non-pickup transitions', async () => {
    const tx = createPickupTransaction();
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'IN_CLEANING',
      nextStatus: 'OUT_FOR_DELIVERY',
      actorUserId: 'user-rider',
    });

    expect(tx.partner.findMany).not.toHaveBeenCalled();
    expect(tx.order.updateMany).toHaveBeenCalledTimes(1);
  });
});

describe('On-site service track (fumigation / cleaning)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function createOnSiteTransaction({
    updateCount = 1,
    riderId = null,
  }: {
    updateCount?: number;
    riderId?: string | null;
  } = {}): TransactionMock {
    return createTransaction({
      order: {
        updateMany: vi.fn().mockResolvedValue({ count: updateCount }),
        findUnique: vi.fn().mockImplementation((args) => {
          // First call: serviceType lookup — an on-site order.
          if (args?.select?.serviceType) {
            return Promise.resolve(SERVICE_TYPE_FUMIGATION);
          }
          if (args?.select) {
            return Promise.resolve({ riderId, totalKobo: 125000 });
          }
          return Promise.resolve({ id: 'order-1', status: 'IN_PROGRESS' });
        }),
      },
      commission: {
        upsert: vi.fn(),
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: 'commission-new' }),
      },
      rider: {
        update: vi.fn().mockResolvedValue({ id: 'rider-1' }),
      },
    });
  }

  it('transitions a paid on-site order without requiring a rider', async () => {
    const tx = createOnSiteTransaction();
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    const result = await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'PAID_UNASSIGNED',
      nextStatus: 'SCHEDULED',
      actorUserId: 'user-admin',
    });

    expect(result).toMatchObject({ id: 'order-1', status: 'IN_PROGRESS' });
    // No rider guard in the where clause, and no partner routing attempt.
    expect(tx.order.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'order-1',
          status: 'PAID_UNASSIGNED',
          paymentStatus: 'PAID',
        }),
        data: { status: 'SCHEDULED' },
      })
    );
    expect(tx.order.updateMany).toHaveBeenCalledTimes(1);
  });

  it('rejects laundry-track statuses for an on-site order', async () => {
    const tx = createOnSiteTransaction();
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    // RIDER_ASSIGNED → PICKED_UP is a valid state-machine transition, but it
    // belongs to the laundry track, so the on-site guard must stop it.
    await expect(
      transitionPaidOrder({
        orderId: 'order-1',
        currentStatus: 'RIDER_ASSIGNED',
        nextStatus: 'PICKED_UP',
        actorUserId: 'user-rider',
      })
    ).rejects.toThrow('On-site service orders cannot transition');

    expect(tx.order.updateMany).not.toHaveBeenCalled();
  });

  it('rejects on-site statuses for a laundry order', async () => {
    const tx = createOnSiteTransaction();
    // Override the serviceType lookup to report a laundry order.
    (tx.order.findUnique as ReturnType<typeof vi.fn>).mockImplementation((args: unknown) => {
      const query = args as { select?: { serviceType?: unknown } } | undefined;
      if (query?.select?.serviceType) {
        return Promise.resolve(SERVICE_TYPE_LAUNDRY);
      }
      return Promise.resolve({ id: 'order-1', status: 'SCHEDULED' });
    });
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    await expect(
      transitionPaidOrder({
        orderId: 'order-1',
        currentStatus: 'PAID_UNASSIGNED',
        nextStatus: 'SCHEDULED',
        actorUserId: 'user-admin',
      })
    ).rejects.toThrow('Laundry orders cannot transition');

    expect(tx.order.updateMany).not.toHaveBeenCalled();
  });
});

describe('Rider wallet crediting on order completion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function createCompletionTransaction({
    riderId = 'rider-1',
    pickupRiderId = 'rider-1',
    commissionKobo = 25000,
    updateCount = 1,
    alreadyCredited = false,
  }: {
    riderId?: string | null;
    pickupRiderId?: string | null;
    commissionKobo?: number | null;
    updateCount?: number;
    alreadyCredited?: boolean;
  } = {}): TransactionMock & { rider: { update: ReturnType<typeof vi.fn> } } {
    return createTransaction({
      order: {
        updateMany: vi.fn().mockResolvedValue({ count: updateCount }),
        findUnique: vi.fn().mockImplementation((args) => {
          // First findUnique call: the serviceType lookup (track enforcement).
          // Then, for COMPLETED: the completion credit lookup (select riderId).
          // Final call: the returned order.
          if (args?.select?.serviceType) {
            return Promise.resolve({ ...SERVICE_TYPE_LAUNDRY, riderId: pickupRiderId });
          }
          if (args?.select) {
            return Promise.resolve({ riderId, totalKobo: 125000 });
          }
          return Promise.resolve({ id: 'order-1', status: 'COMPLETED' });
        }),
      },
      commission: {
        upsert: vi.fn(),
        findUnique: vi.fn().mockResolvedValue(
          commissionKobo === null
            ? null
            : {
                amountKobo: commissionKobo,
                walletCreditedAt: alreadyCredited ? new Date() : null,
              }
        ),
        // Compare-and-set on walletCreditedAt: 0 when someone already credited.
        updateMany: vi.fn().mockResolvedValue({ count: alreadyCredited ? 0 : 1 }),
        create: vi.fn().mockResolvedValue({ id: 'commission-new' }),
      },
      rider: {
        update: vi.fn().mockResolvedValue({ id: 'rider-1' }),
      },
      partner: {
        // PICKED_UP transitions now consult the partner pool; this fixture
        // tests completion crediting, so no partner gets routed.
        findMany: vi.fn().mockResolvedValue([]),
      },
    }) as TransactionMock & { rider: { update: ReturnType<typeof vi.fn> } };
  }

  it('credits the wallet with the commission amount when an order completes', async () => {
    const tx = createCompletionTransaction({ commissionKobo: 25000 });
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    const result = await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'OUT_FOR_DELIVERY',
      nextStatus: 'COMPLETED',
      actorUserId: 'user-rider',
    });

    expect(result).toMatchObject({ id: 'order-1', status: 'COMPLETED' });
    expect(tx.commission.findUnique).toHaveBeenCalledWith({
      where: { orderId_riderId: { orderId: 'order-1', riderId: 'rider-1' } },
      select: { amountKobo: true, walletCreditedAt: true },
    });
    expect(tx.rider.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'rider-1' },
        data: {
          walletBalanceKobo: { increment: 25000 },
          walletBalance: { increment: 250 },
        },
      })
    );
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'RIDER_WALLET_CREDITED' }),
      })
    );
  });

  it('falls back to flat rider commission when no commission row exists', async () => {
    const tx = createCompletionTransaction({ commissionKobo: null, riderId: 'rider-1' });
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'OUT_FOR_DELIVERY',
      nextStatus: 'COMPLETED',
      actorUserId: 'user-rider',
    });

    expect(tx.commission.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          amountKobo: RIDER_COMMISSION_KOBO,
          amount: koboToNaira(RIDER_COMMISSION_KOBO),
          riderId: 'rider-1',
          status: 'PENDING',
        }),
      })
    );
    expect(tx.rider.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          walletBalanceKobo: { increment: RIDER_COMMISSION_KOBO },
          walletBalance: { increment: koboToNaira(RIDER_COMMISSION_KOBO) },
        },
      })
    );
  });

  it('credits the pickup rider when the items reach the shop, even though the return is someone else', async () => {
    const tx = createCompletionTransaction({
      pickupRiderId: 'rider-pickup',
      commissionKobo: 20000,
    });
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'PICKED_UP',
      nextStatus: 'IN_CLEANING',
      actorUserId: 'user-rider',
    });

    expect(tx.commission.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { orderId_riderId: { orderId: 'order-1', riderId: 'rider-pickup' } },
      })
    );
    expect(tx.rider.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'rider-pickup' },
        data: {
          walletBalanceKobo: { increment: 20000 },
          walletBalance: { increment: 200 },
        },
      })
    );
  });

  it('starts the return trip afresh when the order enters cleaning', async () => {
    const tx = createCompletionTransaction();
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'PICKED_UP',
      nextStatus: 'IN_CLEANING',
      actorUserId: 'user-rider',
    });

    expect(tx.order.updateMany.mock.calls[0][0].data).toMatchObject({
      status: 'IN_CLEANING',
      riderId: null,
      riderAcceptedAt: null,
      riderResponseDueAt: null,
      declinedRiderIds: { set: [] },
    });
  });

  it('pays a rider who ran both legs for the second one too', async () => {
    // Credited at the shop, so the return fee is added to the same row.
    const tx = createCompletionTransaction({ alreadyCredited: true });
    const update = vi.fn();
    Object.assign(tx.commission, { update });
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'OUT_FOR_DELIVERY',
      nextStatus: 'COMPLETED',
      actorUserId: 'user-rider',
    });

    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { amountKobo: { increment: 20000 }, amount: { increment: 200 } },
      })
    );
    expect(tx.rider.update).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['RIDER_ASSIGNED', 'PICKED_UP'],
    ['PICKED_UP', 'IN_CLEANING'],
    ['OUT_FOR_DELIVERY', 'COMPLETED'],
  ] as const)('will not move %s to %s unless the rider has accepted', async (from, to) => {
    const tx = createCompletionTransaction();
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: from,
      nextStatus: to,
      actorUserId: 'user-admin',
    });

    expect(tx.order.updateMany.mock.calls[0][0].where).toMatchObject({
      riderId: { not: null },
      riderAcceptedAt: { not: null },
    });
  });

  it('does not require a rider to move a cleaned order out for delivery', async () => {
    const tx = createCompletionTransaction();
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'IN_CLEANING',
      nextStatus: 'OUT_FOR_DELIVERY',
      actorUserId: 'partner-user',
    });

    const where = tx.order.updateMany.mock.calls[0][0].where;
    expect(where).not.toHaveProperty('riderId');
    expect(where).not.toHaveProperty('riderAcceptedAt');
  });

  it('does not credit anything when the guarded transition loses the race', async () => {
    const tx = createCompletionTransaction({ updateCount: 0 });
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    const result = await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'OUT_FOR_DELIVERY',
      nextStatus: 'COMPLETED',
      actorUserId: 'user-rider',
    });

    expect(result).toBeNull();
    expect(tx.rider.update).not.toHaveBeenCalled();
    expect(tx.commission.findUnique).not.toHaveBeenCalled();
  });

  it('does not credit anything for non-terminal transitions', async () => {
    const tx = createCompletionTransaction();
    database.$transaction.mockImplementation(
      async (callback: (transaction: typeof tx) => unknown) => callback(tx)
    );

    await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'RIDER_ASSIGNED',
      nextStatus: 'PICKED_UP',
      actorUserId: 'user-rider',
    });

    expect(tx.rider.update).not.toHaveBeenCalled();
    expect(tx.commission.findUnique).not.toHaveBeenCalled();
  });
});
