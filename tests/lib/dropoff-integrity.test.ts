import { beforeEach, describe, expect, it, vi } from 'vitest';

const database = vi.hoisted(() => ({
  $transaction: vi.fn(),
  order: { findUnique: vi.fn() },
}));
const dropoff = vi.hoisted(() => ({ routeDropoffOrder: vi.fn() }));
const alerts = vi.hoisted(() => ({ raiseAdminAttention: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: database }));
vi.mock('@/lib/admin-alerts', () => alerts);
vi.mock('@/lib/dropoff', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/dropoff')>()),
  routeDropoffOrder: dropoff.routeDropoffOrder,
}));

import {
  assignRiderToPaidOrder,
  confirmOrderPayment,
  transitionPaidOrder,
} from '../../src/lib/order-integrity';

const DROPOFF = { serviceType: 'LAUNDRY', pickupOption: 'PARTNER_DROPOFF', riderId: null };
const HOME = { serviceType: 'LAUNDRY', pickupOption: 'HOME_PICKUP', riderId: null };

function transaction(order: Record<string, unknown>, { updateCount = 1 } = {}) {
  const tx = {
    order: {
      updateMany: vi.fn().mockResolvedValue({ count: updateCount }),
      findUnique: vi.fn().mockImplementation((args) => {
        if (args?.select?.serviceType) return Promise.resolve(order);
        if (args?.select) {
          return Promise.resolve({
            riderId: null,
            partnerId: 'partner-1',
            totalKobo: 100000,
            totalAmount: 1000,
          });
        }
        return Promise.resolve({ id: 'order-1' });
      }),
    },
    commission: {
      upsert: vi.fn().mockResolvedValue({}),
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
      updateMany: vi.fn(),
    },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
    rider: { update: vi.fn() },
    partner: { findMany: vi.fn().mockResolvedValue([]) },
  };
  database.$transaction.mockImplementation(async (cb: (t: typeof tx) => unknown) => cb(tx));
  return tx;
}

describe('Drop-off orders in the order state machine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dropoff.routeDropoffOrder.mockResolvedValue(true);
  });

  it('lets the shop receive a paid drop-off straight into cleaning, with no rider', async () => {
    const tx = transaction(DROPOFF);

    const result = await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'PAID_UNASSIGNED',
      nextStatus: 'IN_CLEANING',
      actorUserId: 'partner-user',
    });

    expect(result).toBeTruthy();
    const where = tx.order.updateMany.mock.calls[0][0].where;
    // No rider is asked for; the shop holding the order is.
    expect(where).not.toHaveProperty('riderId');
    expect(where).not.toHaveProperty('riderAcceptedAt');
    expect(where.partnerId).toEqual({ not: null });
    expect(tx.rider.update).not.toHaveBeenCalled();
  });

  it('refuses to send any other order straight from payment into cleaning', async () => {
    transaction(HOME);

    await expect(
      transitionPaidOrder({
        orderId: 'order-1',
        currentStatus: 'PAID_UNASSIGNED',
        nextStatus: 'IN_CLEANING',
        actorUserId: 'someone',
      })
    ).rejects.toThrow(/drop-off/i);
  });

  it('completes a drop-off with no rider, records the shop earning and pays no rider', async () => {
    const tx = transaction(DROPOFF);

    await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'OUT_FOR_DELIVERY',
      nextStatus: 'COMPLETED',
      actorUserId: 'partner-user',
    });

    const where = tx.order.updateMany.mock.calls[0][0].where;
    expect(where).not.toHaveProperty('riderId');
    expect(where.partnerId).toEqual({ not: null });
    // The shop's 85% earning is created, exactly as for a delivered order.
    expect(tx.commission.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ partnerId: 'partner-1', status: 'PENDING' }),
      })
    );
    // Nobody ran a leg, so nobody is paid for one.
    expect(tx.rider.update).not.toHaveBeenCalled();
    expect(tx.commission.create).not.toHaveBeenCalled();
  });

  it('still needs a rider to deliver an order that is not a drop-off', async () => {
    const tx = transaction(HOME);

    await transitionPaidOrder({
      orderId: 'order-1',
      currentStatus: 'OUT_FOR_DELIVERY',
      nextStatus: 'COMPLETED',
      actorUserId: 'rider-user',
    });

    const where = tx.order.updateMany.mock.calls[0][0].where;
    expect(where.riderId).toEqual({ not: null });
    expect(where.riderAcceptedAt).toEqual({ not: null });
  });

  it('does not move a drop-off no shop holds', async () => {
    transaction(DROPOFF, { updateCount: 0 });

    expect(
      await transitionPaidOrder({
        orderId: 'order-1',
        currentStatus: 'PAID_UNASSIGNED',
        nextStatus: 'IN_CLEANING',
        actorUserId: 'partner-user',
      })
    ).toBeNull();
  });
});

describe('Riders and drop-off orders', () => {
  beforeEach(() => vi.clearAllMocks());

  function riderTransaction(order: Record<string, unknown>) {
    const tx = {
      order: {
        findUnique: vi.fn().mockResolvedValue(order),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      commission: { upsert: vi.fn() },
      rider: { update: vi.fn() },
      auditLog: { create: vi.fn() },
    };
    database.$transaction.mockImplementation(async (cb: (t: typeof tx) => unknown) => cb(tx));
    return tx;
  }

  it.each(['PAID_UNASSIGNED', 'OUT_FOR_DELIVERY'])(
    'will not give a rider a drop-off order that is %s, however they ask',
    async (status) => {
      const tx = riderTransaction({ ...DROPOFF, status, paymentStatus: 'PAID' });

      const result = await assignRiderToPaidOrder({
        orderId: 'order-1',
        riderId: 'rider-1',
        actorUserId: 'admin-user',
        accepted: true,
      });

      expect(result).toBeNull();
      expect(tx.order.updateMany).not.toHaveBeenCalled();
    }
  );

  it('still lets a rider take a home-pickup order', async () => {
    const tx = riderTransaction({ ...HOME, status: 'PAID_UNASSIGNED', paymentStatus: 'PAID' });
    tx.order.findUnique
      .mockResolvedValueOnce({ ...HOME, status: 'PAID_UNASSIGNED', paymentStatus: 'PAID' })
      .mockResolvedValue({ id: 'order-1' });

    await assignRiderToPaidOrder({ orderId: 'order-1', riderId: 'rider-1', actorUserId: 'u' });

    expect(tx.order.updateMany).toHaveBeenCalled();
  });
});

describe('Payment of a drop-off order', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dropoff.routeDropoffOrder.mockResolvedValue(true);
  });

  function payment(order: Record<string, unknown>) {
    const tx = {
      paymentEvent: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({}),
      },
      order: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue({ id: 'order-1', ...order }),
      },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    database.$transaction.mockImplementation(async (cb: (t: typeof tx) => unknown) => cb(tx));
  }

  const input = {
    reference: 'ref-1',
    amountKobo: 5000,
    status: 'success',
    currency: 'NGN',
    eventType: 'verification' as const,
  };

  it('is offered to a shop as soon as it is paid', async () => {
    payment(DROPOFF);

    const result = await confirmOrderPayment({ id: 'order-1', totalKobo: 5000 }, input);

    expect(result).toMatchObject({ ok: true, alreadyProcessed: false });
    expect(dropoff.routeDropoffOrder).toHaveBeenCalledWith('order-1');
  });

  it('is not routed for a replayed payment event', async () => {
    payment(DROPOFF);
    database.$transaction.mockImplementation(async (cb) =>
      cb({
        paymentEvent: { findUnique: vi.fn().mockResolvedValue({ id: 'e' }) },
        order: { findUnique: vi.fn().mockResolvedValue({ id: 'order-1', ...DROPOFF }) },
      })
    );

    await confirmOrderPayment({ id: 'order-1', totalKobo: 5000 }, input);

    expect(dropoff.routeDropoffOrder).not.toHaveBeenCalled();
  });

  it('leaves a home-pickup order for riders, as before', async () => {
    payment(HOME);

    await confirmOrderPayment({ id: 'order-1', totalKobo: 5000 }, input);

    expect(dropoff.routeDropoffOrder).not.toHaveBeenCalled();
  });

  it('still confirms the payment when routing throws', async () => {
    payment(DROPOFF);
    dropoff.routeDropoffOrder.mockRejectedValue(new Error('boom'));

    const result = await confirmOrderPayment({ id: 'order-1', totalKobo: 5000 }, input);

    expect(result).toMatchObject({ ok: true, alreadyProcessed: false });
  });
});
