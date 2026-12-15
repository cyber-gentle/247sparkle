import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  rider: { findMany: vi.fn(), findUnique: vi.fn() },
  order: { findUnique: vi.fn(), findMany: vi.fn(), updateMany: vi.fn() },
  auditLog: { create: vi.fn() },
  $transaction: vi.fn(),
}));
const integrity = vi.hoisted(() => ({
  assignRiderToPaidOrder: vi.fn(),
  recordRiderAcceptance: vi.fn(),
}));
const notifications = vi.hoisted(() => ({ notifyOrderStatusChange: vi.fn() }));
const alerts = vi.hoisted(() => ({ raiseAdminAttention: vi.fn() }));
const mail = vi.hoisted(() => ({ sendEmail: vi.fn() }));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('@/lib/order-integrity', () => integrity);
vi.mock('@/lib/order-notifications', () => notifications);
vi.mock('@/lib/admin-alerts', () => alerts);
vi.mock('@/lib/email', () => mail);

import {
  acceptRiderOffer,
  autoAssignReturnRider,
  declineRiderOffer,
  expireRiderOffers,
  findNextRider,
  sweepReturnDeliveries,
} from '@/lib/rider-routing';

const readyOrder = {
  status: 'OUT_FOR_DELIVERY',
  paymentStatus: 'PAID',
  riderId: null,
  serviceType: 'LAUNDRY',
  declinedRiderIds: [] as string[],
};

const rider = (id: string, active: number) => ({ id, _count: { assignedOrders: active } });

describe('rider job offers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.order.findUnique.mockResolvedValue(readyOrder);
    db.rider.findMany.mockResolvedValue([rider('rider-1', 0)]);
    db.rider.findUnique.mockResolvedValue({ user: { email: 'r@example.com', fullName: 'Ade' } });
    db.auditLog.create.mockResolvedValue({});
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

    it('skips riders who already said no to this job', async () => {
      await findNextRider({ excludeIds: ['rider-9'] });

      expect(db.rider.findMany.mock.calls[0][0].where.id).toEqual({ notIn: ['rider-9'] });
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
    beforeEach(() => {
      // After the offer the order carries the rider.
      db.order.findUnique
        .mockResolvedValueOnce(readyOrder)
        .mockResolvedValue({ riderId: 'rider-1' });
    });

    it('offers the job and never replaces a rider a person chose', async () => {
      const outcome = await autoAssignReturnRider('order-1');

      expect(outcome).toEqual({ assigned: true, riderId: 'rider-1' });
      expect(integrity.assignRiderToPaidOrder).toHaveBeenCalledWith({
        orderId: 'order-1',
        riderId: 'rider-1',
        actorUserId: null,
        onlyIfUnassigned: true,
      });
      // an offer, so it is not marked accepted
      expect(integrity.assignRiderToPaidOrder.mock.calls[0][0]).not.toHaveProperty('accepted');
      expect(alerts.raiseAdminAttention).not.toHaveBeenCalled();
    });

    it('asks the rider to answer, and does not tell the customer yet', async () => {
      await autoAssignReturnRider('order-1');

      expect(mail.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: 'r@example.com',
          text: expect.stringContaining('accept or decline within 30 minutes'),
        })
      );
      // The customer hears once a rider has actually accepted.
      expect(notifications.notifyOrderStatusChange).not.toHaveBeenCalled();
      expect(db.auditLog.create.mock.calls[0][0].data).toMatchObject({
        action: 'RIDER_AUTO_OFFERED',
        entityId: 'order-1',
      });
    });

    it('skips riders who already declined this order', async () => {
      db.order.findUnique.mockReset();
      db.order.findUnique
        .mockResolvedValueOnce({ ...readyOrder, declinedRiderIds: ['rider-7'] })
        .mockResolvedValue({ riderId: 'rider-1' });

      await autoAssignReturnRider('order-1');

      expect(db.rider.findMany.mock.calls[0][0].where.id).toEqual({ notIn: ['rider-7'] });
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
      expect(mail.sendEmail).not.toHaveBeenCalled();
      expect(alerts.raiseAdminAttention).not.toHaveBeenCalled();
    });
  });

  describe('autoAssignReturnRider guards', () => {
    it.each([
      ['already has a rider', { riderId: 'rider-9' }],
      ['is not out for delivery', { status: 'IN_CLEANING' }],
      ['is not paid', { paymentStatus: 'PENDING' }],
      ['is not laundry', { serviceType: 'FUMIGATION' }],
      ['the customer collects themselves', { pickupOption: 'PARTNER_DROPOFF' }],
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

  describe('acceptRiderOffer', () => {
    function acceptTx(order: unknown, claimed = 1) {
      const tx = {
        order: {
          findUnique: vi.fn().mockResolvedValue(order),
          updateMany: vi.fn().mockResolvedValue({ count: claimed }),
        },
      };
      db.$transaction.mockImplementation(async (cb: (t: typeof tx) => unknown) => cb(tx));
      return tx;
    }

    it('commits the rider, then tells the customer a rider is on the way', async () => {
      const tx = acceptTx({ status: 'RIDER_ASSIGNED' });

      const result = await acceptRiderOffer({
        orderId: 'order-1',
        riderId: 'rider-1',
        actorUserId: 'rider-user',
      });

      expect(result).toEqual({ id: 'order-1', status: 'RIDER_ASSIGNED' });
      // only the rider the order is offered to, and only while unanswered
      expect(tx.order.updateMany.mock.calls[0][0].where).toMatchObject({
        id: 'order-1',
        riderId: 'rider-1',
        riderAcceptedAt: null,
      });
      expect(integrity.recordRiderAcceptance).toHaveBeenCalledWith(tx, {
        orderId: 'order-1',
        riderId: 'rider-1',
        actorUserId: 'rider-user',
      });
      expect(notifications.notifyOrderStatusChange).toHaveBeenCalledWith(
        'order-1',
        'RIDER_ASSIGNED'
      );
    });

    it('tells the customer the order is out for delivery for the return trip', async () => {
      acceptTx({ status: 'OUT_FOR_DELIVERY' });

      await acceptRiderOffer({ orderId: 'order-1', riderId: 'rider-1', actorUserId: 'u' });

      expect(notifications.notifyOrderStatusChange).toHaveBeenCalledWith(
        'order-1',
        'OUT_FOR_DELIVERY'
      );
    });

    it("refuses when the offer is no longer this rider's", async () => {
      acceptTx({ status: 'RIDER_ASSIGNED' }, 0);

      const result = await acceptRiderOffer({
        orderId: 'order-1',
        riderId: 'rider-1',
        actorUserId: 'u',
      });

      expect(result).toBeNull();
      expect(integrity.recordRiderAcceptance).not.toHaveBeenCalled();
      expect(notifications.notifyOrderStatusChange).not.toHaveBeenCalled();
    });

    it('refuses an order that is not at a stage where a rider is offered', async () => {
      acceptTx({ status: 'PICKED_UP' });

      expect(
        await acceptRiderOffer({ orderId: 'order-1', riderId: 'rider-1', actorUserId: 'u' })
      ).toBeNull();
    });
  });

  describe('declineRiderOffer', () => {
    it('sends a declined pickup back to the open list and offers it to the next rider', async () => {
      db.order.findUnique
        .mockResolvedValueOnce({ status: 'RIDER_ASSIGNED', declinedRiderIds: ['rider-0'] })
        // then the re-offer reads the freed order
        .mockResolvedValueOnce({
          ...readyOrder,
          status: 'PAID_UNASSIGNED',
          declinedRiderIds: ['rider-0', 'rider-1'],
        });
      db.order.updateMany.mockResolvedValue({ count: 1 });
      db.rider.findMany.mockResolvedValue([rider('rider-2', 0)]);

      const result = await declineRiderOffer({
        orderId: 'order-1',
        riderId: 'rider-1',
        actorUserId: 'rider-user',
        reason: 'Too far',
      });

      expect(result).toEqual({ declined: true });
      const release = db.order.updateMany.mock.calls[0][0];
      expect(release.where).toMatchObject({ riderId: 'rider-1', riderAcceptedAt: null });
      expect(release.data).toMatchObject({
        riderId: null,
        status: 'PAID_UNASSIGNED',
        declinedRiderIds: { set: ['rider-0', 'rider-1'] },
      });
      expect(db.rider.findMany.mock.calls[0][0].where.id).toEqual({
        notIn: ['rider-0', 'rider-1'],
      });
      expect(integrity.assignRiderToPaidOrder).toHaveBeenCalledWith(
        expect.objectContaining({ riderId: 'rider-2', onlyIfUnassigned: true })
      );
    });

    it('keeps a declined return trip out for delivery and offers it on', async () => {
      db.order.findUnique
        .mockResolvedValueOnce({ status: 'OUT_FOR_DELIVERY', declinedRiderIds: [] })
        .mockResolvedValueOnce({ ...readyOrder, declinedRiderIds: ['rider-1'] });
      db.order.updateMany.mockResolvedValue({ count: 1 });

      await declineRiderOffer({ orderId: 'order-1', riderId: 'rider-1', actorUserId: 'u' });

      expect(db.order.updateMany.mock.calls[0][0].data).not.toHaveProperty('status');
    });

    it('tells the admins when every rider on duty has said no', async () => {
      db.order.findUnique
        .mockResolvedValueOnce({ status: 'OUT_FOR_DELIVERY', declinedRiderIds: [] })
        .mockResolvedValueOnce({ ...readyOrder, declinedRiderIds: ['rider-1'] });
      db.order.updateMany.mockResolvedValue({ count: 1 });
      db.rider.findMany.mockResolvedValue([]);

      await declineRiderOffer({ orderId: 'order-1', riderId: 'rider-1', actorUserId: 'u' });

      expect(alerts.raiseAdminAttention).toHaveBeenCalledWith('order-1', 'NO_RIDER_FOR_RETURN');
    });

    it('uses the pickup reason when a declined pickup has nobody left', async () => {
      db.order.findUnique
        .mockResolvedValueOnce({ status: 'RIDER_ASSIGNED', declinedRiderIds: [] })
        .mockResolvedValueOnce({ ...readyOrder, status: 'PAID_UNASSIGNED' });
      db.order.updateMany.mockResolvedValue({ count: 1 });
      db.rider.findMany.mockResolvedValue([]);

      await declineRiderOffer({ orderId: 'order-1', riderId: 'rider-1', actorUserId: 'u' });

      expect(alerts.raiseAdminAttention).toHaveBeenCalledWith('order-1', 'NO_RIDER_FOR_PICKUP');
    });

    it('does nothing when the rider no longer holds the offer', async () => {
      db.order.findUnique.mockResolvedValue({ status: 'RIDER_ASSIGNED', declinedRiderIds: [] });
      db.order.updateMany.mockResolvedValue({ count: 0 });

      const result = await declineRiderOffer({
        orderId: 'order-1',
        riderId: 'rider-1',
        actorUserId: 'u',
      });

      expect(result).toEqual({ declined: false });
      expect(integrity.assignRiderToPaidOrder).not.toHaveBeenCalled();
    });

    it('cannot decline an order that has moved past the offer stage', async () => {
      db.order.findUnique.mockResolvedValue({ status: 'PICKED_UP', declinedRiderIds: [] });

      expect(
        await declineRiderOffer({ orderId: 'order-1', riderId: 'rider-1', actorUserId: 'u' })
      ).toEqual({ declined: false });
      expect(db.order.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('expireRiderOffers', () => {
    const NOW = new Date('2026-12-14T12:00:00Z');

    it('looks only at unanswered offers past their deadline, or with none', async () => {
      db.order.findMany.mockResolvedValue([]);

      await expireRiderOffers(NOW);

      const where = db.order.findMany.mock.calls[0][0].where;
      expect(where.riderAcceptedAt).toBeNull();
      expect(where.riderId).toEqual({ not: null });
      expect(where.status.in).toEqual(['RIDER_ASSIGNED', 'OUT_FOR_DELIVERY']);
      expect(where.OR).toEqual([{ riderResponseDueAt: { lt: NOW } }, { riderResponseDueAt: null }]);
    });

    it('takes a silent rider off the job and offers it to the next one', async () => {
      db.order.findMany.mockResolvedValue([{ id: 'order-1', riderId: 'rider-silent' }]);
      db.order.findUnique
        .mockResolvedValueOnce({ status: 'OUT_FOR_DELIVERY', declinedRiderIds: [] })
        .mockResolvedValueOnce({ ...readyOrder, declinedRiderIds: ['rider-silent'] });
      db.order.updateMany.mockResolvedValue({ count: 1 });
      db.rider.findMany.mockResolvedValue([rider('rider-next', 0)]);

      const result = await expireRiderOffers(NOW);

      expect(result).toEqual({ examined: 1, moved: 1 });
      expect(db.order.updateMany.mock.calls[0][0].data.declinedRiderIds).toEqual({
        set: ['rider-silent'],
      });
      expect(db.auditLog.create.mock.calls[0][0].data.action).toBe('RIDER_OFFER_EXPIRED');
      expect(integrity.assignRiderToPaidOrder).toHaveBeenCalledWith(
        expect.objectContaining({ riderId: 'rider-next' })
      );
    });

    it('leaves an offer alone when the rider answered mid-sweep', async () => {
      db.order.findMany.mockResolvedValue([{ id: 'order-1', riderId: 'rider-1' }]);
      db.order.findUnique.mockResolvedValue({ status: 'RIDER_ASSIGNED', declinedRiderIds: [] });
      db.order.updateMany.mockResolvedValue({ count: 0 });

      const result = await expireRiderOffers(NOW);

      expect(result).toEqual({ examined: 1, moved: 0 });
      expect(integrity.assignRiderToPaidOrder).not.toHaveBeenCalled();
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
        OR: [{ pickupOption: null }, { pickupOption: { not: 'PARTNER_DROPOFF' } }],
      });
    });

    it('counts what it offered and what is still waiting', async () => {
      db.order.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
      db.order.findUnique
        .mockResolvedValueOnce(readyOrder) // a: offer
        .mockResolvedValueOnce({ riderId: 'rider-1' }) // a: read back
        .mockResolvedValueOnce(readyOrder); // b: no rider left
      db.rider.findMany.mockResolvedValueOnce([rider('rider-1', 0)]).mockResolvedValueOnce([]);

      const result = await sweepReturnDeliveries();

      expect(result).toEqual({ examined: 2, assigned: 1, stillWaiting: 1 });
      expect(alerts.raiseAdminAttention).toHaveBeenCalledWith('b', 'NO_RIDER_FOR_RETURN');
    });
  });
});
