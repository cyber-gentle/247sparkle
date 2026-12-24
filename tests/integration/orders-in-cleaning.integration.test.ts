import { beforeEach, describe, expect, it, vi } from 'vitest';

const email = vi.hoisted(() => ({ sendEmail: vi.fn(async () => ({ delivered: true })) }));
vi.mock('@/lib/email', () => ({ sendEmail: email.sendEmail, isEmailConfigured: () => true }));

import prisma from '@/lib/db';
import { expirePartnerResponses } from '@/lib/partner-response-expiry';
import { PUT as assignPartner } from '@/app/api/admin/orders/[id]/assign-partner/route';
import { POST as updateStatus } from '@/app/api/orders/[id]/status/route';
import { PUT as answerOrder } from '@/app/api/partner/orders/[id]/accept/route';
import { PUT as markReady } from '@/app/api/partner/orders/[id]/ready/route';
import {
  authenticatedJsonRequest,
  createCustomer,
  createPaidUnassignedOrder,
  createRider,
} from './helpers';

const FOUR_HOURS = 4 * 60 * 60 * 1000;

async function createShop(businessName: string) {
  return prisma.partner.create({
    data: {
      businessName,
      ownerName: 'Owner',
      address: '1 Test Street',
      approvalStatus: 'APPROVED',
      user: {
        create: {
          fullName: 'Owner',
          email: `shop-${crypto.randomUUID()}@example.test`,
          passwordHash: 'unused',
          role: 'PARTNER',
        },
      },
    },
    include: { user: true },
  });
}
type Shop = Awaited<ReturnType<typeof createShop>>;

describe('an order whose items are at a shop', () => {
  let first: Shop;
  let second: Shop;
  let orderId: string;
  let rider: Awaited<ReturnType<typeof createRider>>;

  beforeEach(async () => {
    first = await createShop('First Shop');
    second = await createShop('Second Shop');
    rider = await createRider();
    const { customer } = await createCustomer();
    orderId = (await createPaidUnassignedOrder(customer.id)).id;
    // On its way to the first shop, which has not answered.
    await setOrder({
      status: 'PICKED_UP',
      riderId: rider.rider.id,
      riderAcceptedAt: new Date(),
      partnerId: first.id,
      partnerResponseDueAt: new Date(Date.now() + 1000),
    });
  });

  const setOrder = (data: object) => prisma.order.update({ where: { id: orderId }, data });
  const theOrder = () => prisma.order.findUniqueOrThrow({ where: { id: orderId } });
  const params = () => ({ params: Promise.resolve({ id: orderId }) });
  const as = (user: { id: string; email: string }, role: 'RIDER' | 'PARTNER' | 'ADMIN') => ({
    userId: user.id,
    email: user.email,
    role,
  });

  const handOver = async (partnerId?: string) =>
    updateStatus(
      await authenticatedJsonRequest('/status', as(rider.user, 'RIDER'), {
        status: 'IN_CLEANING',
        partnerId,
      }),
      params()
    );
  async function asAdmin() {
    const admin = await prisma.user.create({
      data: {
        fullName: 'Admin',
        email: `admin-${crypto.randomUUID()}@example.test`,
        passwordHash: 'unused',
        role: 'ADMIN',
      },
    });
    return as(admin, 'ADMIN');
  }
  const route = async (partnerId: string) =>
    assignPartner(
      await authenticatedJsonRequest('/assign-partner', await asAdmin(), { partnerId }, 'PUT'),
      params()
    );

  it('stays with the shop that received it, even if that shop never tapped Accept', async () => {
    expect((await handOver(first.id)).status).toBe(200);
    expect((await theOrder()).partnerAcceptedAt).not.toBeNull();

    await expirePartnerResponses(new Date(Date.now() + FOUR_HOURS));

    expect(await theOrder()).toMatchObject({ status: 'IN_CLEANING', partnerId: first.id });
  });

  it('is not taken from a shop that received it before this rule existed', async () => {
    await setOrder({ status: 'IN_CLEANING', riderId: null, partnerAcceptedAt: null });
    await expirePartnerResponses(new Date(Date.now() + FOUR_HOURS));
    expect((await theOrder()).partnerId).toBe(first.id);
  });

  it('still moves on from a silent shop while the rider has the items', async () => {
    await expirePartnerResponses(new Date(Date.now() + FOUR_HOURS));
    expect((await theOrder()).partnerId).toBe(second.id);
  });

  it('refuses a handover to a shop the order has since left', async () => {
    await expirePartnerResponses(new Date(Date.now() + FOUR_HOURS));

    const response = await handOver(first.id);

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: 'PARTNER_CHANGED',
      error: expect.stringContaining('Second Shop'),
    });
    expect((await theOrder()).status).toBe('PICKED_UP');
  });

  it('never ends up in cleaning at one shop and routed to another when both happen at once', async () => {
    await setOrder({ partnerResponseDueAt: new Date(Date.now() - 1000) });
    const [response] = await Promise.all([handOver(first.id), expirePartnerResponses()]);
    const order = await theOrder();
    if (response.status === 200) {
      expect(order).toMatchObject({ status: 'IN_CLEANING', partnerId: first.id });
    } else {
      expect(order).toMatchObject({ status: 'PICKED_UP', partnerId: second.id });
    }
  });

  it('cannot be declined once the shop has the items', async () => {
    await setOrder({ status: 'IN_CLEANING', riderId: null });
    const response = await answerOrder(
      await authenticatedJsonRequest(
        '/accept',
        as(first.user, 'PARTNER'),
        { action: 'DECLINE', reason: 'Too busy' },
        'PUT'
      ),
      params()
    );
    expect(response.status).toBe(409);
    expect((await theOrder()).partnerId).toBe(first.id);
  });

  it('can be rescued by an admin when it has no shop and no rider, then finished', async () => {
    await setOrder({ status: 'IN_CLEANING', riderId: null, partnerId: null });

    // Nobody would be paid for it like this.
    const tooSoon = await updateStatus(
      await authenticatedJsonRequest('/status', await asAdmin(), { status: 'OUT_FOR_DELIVERY' }),
      params()
    );
    expect(tooSoon.status).toBe(409);

    expect((await route(first.id)).status).toBe(200);
    await expirePartnerResponses(new Date(Date.now() + FOUR_HOURS));
    expect(await theOrder()).toMatchObject({ partnerId: first.id, partnerResponseDueAt: null });

    const ready = await markReady(
      await authenticatedJsonRequest('/ready', as(first.user, 'PARTNER'), {}, 'PUT'),
      params()
    );
    expect(ready.status).toBe(200);
    expect((await theOrder()).status).toBe('OUT_FOR_DELIVERY');
  });

  it('can be moved by an admin from the wrong shop to the one holding the items', async () => {
    await setOrder({ status: 'IN_CLEANING', riderId: null, partnerId: second.id });
    expect((await route(first.id)).status).toBe(200);
    expect(await theOrder()).toMatchObject({
      partnerId: first.id,
      partnerAcceptedAt: expect.any(Date),
      declinedPartnerIds: [second.id],
    });
    await vi.waitFor(() =>
      expect(email.sendEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          to: first.user.email,
          subject: expect.stringContaining('is with your shop'),
        })
      )
    );
    // Repeating the request changes nothing.
    expect((await route(first.id)).status).toBe(409);
  });

  it('asks the new shop to accept when an admin moves it before the handover', async () => {
    expect((await route(second.id)).status).toBe(200);
    expect(await theOrder()).toMatchObject({
      partnerId: second.id,
      partnerAcceptedAt: null,
      partnerResponseDueAt: expect.any(Date),
    });
  });
});
