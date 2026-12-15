import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  rider: { findMany: vi.fn(), findUnique: vi.fn() },
  order: { findUnique: vi.fn(), findMany: vi.fn() },
  auditLog: { create: vi.fn() },
}));
const integrity = vi.hoisted(() => ({ assignRiderToPaidOrder: vi.fn() }));
const notifications = vi.hoisted(() => ({ notifyOrderStatusChange: vi.fn() }));
const alerts = vi.hoisted(() => ({ raiseAdminAttention: vi.fn() }));
const mail = vi.hoisted(() => ({ sendEmail: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/order-integrity', () => integrity);
vi.mock('@/lib/order-notifications', () => notifications);
vi.mock('@/lib/admin-alerts', () => alerts);
vi.mock('@/lib/email', () => mail);

import { autoAssignReturnRider, findNextRider, sweepReturnDeliveries } from '@/lib/rider-routing';

const readyOrder = {
  status: 'OUT_FOR_DELIVERY',
  paymentStatus: 'PAID',
  riderId: null,
  serviceType: 'LAUNDRY',
};

const rider = (id: string, active: number) => ({ id, _count: { assignedOrders: active } });

describe('return-delivery rider routing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.order.findUnique.mockResolvedValue(readyOrder);
    db.rider.findMany.mockResolvedValue([rider('rider-1', 0)]);
    db.rider.findUnique.mockResolvedValue({ user: { email: 'r@example.com', fullName: 'Ade' } });
    integrity.assignRiderToPaidOrder.mockResolvedValue({ id: 'order-1' });
    notifications.notifyOrderStatusChange.mockResolvedValue(undefined);
    mail.sendEmail.mockResolvedValue({ delivered: true });
  });

  describe('findNextRider', () => {
    it('only considers approved riders who are on duty', async () => {
      await findNextRider();

      expect(db.rider.findMany.mock.calls[0][0].where).toEqual({
        approvalStatus: 'APPROVED',
        availabilityStatus: 'WORKING',
      });
    });

    it('picks the rider carrying the fewest open orders', async () => {
      db.rider.findMany.mockResolvedValue([rider('busy', 3), rider('free', 0), rider('some', 1)]);

      expect(await findNextRider()).toEqual({ id: 'free' });
    });

    it('returns null when nobody is on duty', async () => {
      db.rider.findMany.mockResolvedValue([]);

      expect(await findNextRider()).toBeNull();
    });
  });

  describe('autoAssignReturnRider', () => {
    it('assigns the least busy rider and never replaces one a person chose', async () => {
      const outcome = await autoAssignReturnRider('order-1');

      expect(outcome).toEqual({ assigned: true, riderId: 'rider-1' });
      expect(integrity.assignRiderToPaidOrder).toHaveBeenCalledWith({
        orderId: 'order-1',
        riderId: 'rider-1',
        actorUserId: null,
        onlyIfUnassigned: true,
      });
      expect(alerts.raiseAdminAttention).not.toHaveBeenCalled();
    });

    it('tells the customer and the rider, and leaves an audit record', async () => {
      await autoAssignReturnRider('order-1');

      expect(notifications.notifyOrderStatusChange).toHaveBeenCalledWith(
        'order-1',
        'OUT_FOR_DELIVERY'
      );
      expect(mail.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'r@example.com' }));
      expect(db.auditLog.create.mock.calls[0][0].data).toMatchObject({
        action: 'RETURN_RIDER_AUTO_ASSIGNED',
        entityId: 'order-1',
      });
    });

    it('asks for manual attention when nobody is on duty', async () => {
      db.rider.findMany.mockResolvedValue([]);

      const outcome = await autoAssignReturnRider('order-1');

      expect(outcome).toEqual({ assigned: false });
      expect(alerts.raiseAdminAttention).toHaveBeenCalledWith('order-1', 'NO_RIDER_FOR_RETURN');
      expect(integrity.assignRiderToPaidOrder).not.toHaveBeenCalled();
    });

    it('stands down when another assignment won the race', async () => {
      integrity.assignRiderToPaidOrder.mockResolvedValue(null);

      const outcome = await autoAssignReturnRider('order-1');

      expect(outcome).toEqual({ assigned: false });
      expect(notifications.notifyOrderStatusChange).not.toHaveBeenCalled();
      expect(alerts.raiseAdminAttention).not.toHaveBeenCalled();
    });

    it.each([
      ['already has a rider', { riderId: 'rider-9' }],
      ['is not out for delivery', { status: 'IN_CLEANING' }],
      ['is not paid', { paymentStatus: 'PENDING' }],
      ['is not laundry', { serviceType: 'FUMIGATION' }],
    ])('does nothing for an order that %s', async (_label, patch) => {
      db.order.findUnique.mockResolvedValue({ ...readyOrder, ...patch });

      expect(await autoAssignReturnRider('order-1')).toEqual({ assigned: false });
      expect(db.rider.findMany).not.toHaveBeenCalled();
      expect(alerts.raiseAdminAttention).not.toHaveBeenCalled();
    });

    it('does nothing for an order that does not exist', async () => {
      db.order.findUnique.mockResolvedValue(null);

      expect(await autoAssignReturnRider('missing')).toEqual({ assigned: false });
    });
  });

  describe('sweepReturnDeliveries', () => {
    it('looks only at paid laundry orders out for delivery with no rider', async () => {
      db.order.findMany.mockResolvedValue([]);

      await sweepReturnDeliveries();

      expect(db.order.findMany.mock.calls[0][0].where).toEqual({
        status: 'OUT_FOR_DELIVERY',
        serviceType: 'LAUNDRY',
        paymentStatus: 'PAID',
        riderId: null,
      });
    });

    it('counts what it assigned and what is still waiting', async () => {
      db.order.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
      db.rider.findMany.mockResolvedValueOnce([rider('rider-1', 0)]).mockResolvedValueOnce([]);

      const result = await sweepReturnDeliveries();

      expect(result).toEqual({ examined: 2, assigned: 1, stillWaiting: 1 });
      expect(alerts.raiseAdminAttention).toHaveBeenCalledWith('b', 'NO_RIDER_FOR_RETURN');
    });
  });
});
