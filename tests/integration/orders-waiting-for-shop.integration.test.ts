import { beforeEach, describe, expect, it, vi } from 'vitest';

const email = vi.hoisted(() => ({ sendEmail: vi.fn(async () => ({ delivered: true })) }));
vi.mock('@/lib/email', () => ({ sendEmail: email.sendEmail, isEmailConfigured: () => true }));

import prisma from '@/lib/db';
import { sweepOrdersWithoutShop } from '@/lib/dropoff';
import { expirePartnerResponses } from '@/lib/partner-response-expiry';
import { PUT as assignPartner } from '@/app/api/admin/orders/[id]/assign-partner/route';
import { PUT as answerOrder } from '@/app/api/partner/orders/[id]/accept/route';
import { authenticatedJsonRequest, createCustomer, createPaidUnassignedOrder } from './helpers';

const HOUR = 60 * 60 * 1000;
const inHours = (hours: number) => new Date(Date.now() + hours * HOUR);

async function createUser(role: 'PARTNER' | 'ADMIN') {
  return prisma.user.create({
    data: {
      fullName: role,
      email: `${role.toLowerCase()}-${crypto.randomUUID()}@example.test`,
      passwordHash: 'unused',
      role,
    },
  });
}

async function createShop(businessName: string) {
  const user = await createUser('PARTNER');
  return prisma.partner.create({
    data: {
      businessName,
      ownerName: 'Owner',
      address: '1 Test Street',
      approvalStatus: 'APPROVED',
      userId: user.id,
    },
    include: { user: true },
  });
}
type Shop = Awaited<ReturnType<typeof createShop>>;

describe('a paid order waiting for a shop', () => {
  let shop: Shop;
  let orderId: string;

  beforeEach(async () => {
    shop = await createShop('Only Shop');
    const { customer } = await createCustomer();
    orderId = (await createPaidUnassignedOrder(customer.id)).id;
    await setOrder({ pickupOption: 'PARTNER_DROPOFF' });
  });

  const setOrder = (data: object) => prisma.order.update({ where: { id: orderId }, data });
  const theOrder = () => prisma.order.findUniqueOrThrow({ where: { id: orderId } });
  const params = () => ({ params: Promise.resolve({ id: orderId }) });
  /** The shop holding the order ignores it until the deadline passes. */
  const letItLapse = async () => {
    await setOrder({ partnerResponseDueAt: new Date(Date.now() - 1000) });
    await expirePartnerResponses();
  };
  const answer = async (by: Shop, action: 'ACCEPT' | 'DECLINE') =>
    answerOrder(
      await authenticatedJsonRequest(
        '/accept',
        { userId: by.user.id, email: by.user.email, role: 'PARTNER' },
        { action, reason: 'Too busy' },
        'PUT'
      ),
      params()
    );
  const adminRoutes = async (partnerId: string) => {
    const admin = await createUser('ADMIN');
    return assignPartner(
      await authenticatedJsonRequest(
        '/assign-partner',
        { userId: admin.id, email: admin.email, role: 'ADMIN' },
        { partnerId },
        'PUT'
      ),
      params()
    );
  };

  it('is offered again to a shop that missed it, after a rest, and can then be accepted', async () => {
    await sweepOrdersWithoutShop();
    await letItLapse();
    expect((await theOrder()).partnerId).toBeNull();

    await sweepOrdersWithoutShop(inHours(5));
    expect((await theOrder()).partnerId).toBeNull();

    await sweepOrdersWithoutShop(inHours(7));
    expect((await theOrder()).partnerId).toBe(shop.id);
    expect((await answer(shop, 'ACCEPT')).status).toBe(200);
  });

  it('goes to a shop that has not had it before one that missed it', async () => {
    await sweepOrdersWithoutShop();
    await letItLapse();
    const fresh = await createShop('New Shop');

    await sweepOrdersWithoutShop(inHours(48));

    expect((await theOrder()).partnerId).toBe(fresh.id);
  });

  it('never goes back to a shop that declined, whatever happens afterwards', async () => {
    await sweepOrdersWithoutShop();
    expect((await answer(shop, 'DECLINE')).status).toBe(200);
    expect((await theOrder()).declinedPartnerIds).toEqual([shop.id]);

    const other = await createShop('Other Shop');
    await sweepOrdersWithoutShop();
    expect((await theOrder()).partnerId).toBe(other.id);
    expect((await answer(other, 'DECLINE')).status).toBe(200);

    await sweepOrdersWithoutShop(inHours(48));
    expect((await theOrder()).partnerId).toBeNull();
  });

  it('respects a decline that came after a missed offer', async () => {
    await sweepOrdersWithoutShop();
    await letItLapse();
    await sweepOrdersWithoutShop(inHours(7));
    expect((await answer(shop, 'DECLINE')).status).toBe(200);

    await sweepOrdersWithoutShop(inHours(48));

    expect((await theOrder()).partnerId).toBeNull();
  });

  it('is retried too when a rider already has the items', async () => {
    await setOrder({ status: 'PICKED_UP', pickupOption: 'HOME_PICKUP' });
    await sweepOrdersWithoutShop();
    await letItLapse();

    await sweepOrdersWithoutShop(inHours(7));

    expect(await theOrder()).toMatchObject({ status: 'PICKED_UP', partnerId: shop.id });
  });

  it('is left alone while a home pickup is still waiting for a rider', async () => {
    await setOrder({ pickupOption: 'HOME_PICKUP' });
    expect(await sweepOrdersWithoutShop()).toMatchObject({ examined: 0 });
  });

  it('can be moved by an admin while a shop is silent, but not once it accepts', async () => {
    await sweepOrdersWithoutShop();
    const other = await createShop('Other Shop');

    expect((await adminRoutes(other.id)).status).toBe(200);
    expect((await theOrder()).partnerId).toBe(other.id);

    expect((await answer(other, 'ACCEPT')).status).toBe(200);
    expect((await adminRoutes(shop.id)).status).toBe(409);
    expect((await theOrder()).partnerId).toBe(other.id);
  });
});
