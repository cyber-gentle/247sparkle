import { beforeEach, describe, expect, it, vi } from 'vitest';

const email = vi.hoisted(() => ({ sendEmail: vi.fn(async () => ({ delivered: true })) }));
vi.mock('@/lib/email', () => ({ sendEmail: email.sendEmail, isEmailConfigured: () => true }));
const paystack = vi.hoisted(() => ({
  createTransferRecipient: vi.fn(async () => ({ data: { recipient_code: 'RCP' } })),
  initiateTransfer: vi.fn(async (_input: { amountKobo: number; reference: string }) => ({
    data: { status: 'success', transfer_code: 'TRF' },
  })),
  verifyTransfer: vi.fn(),
  initializePayment: vi.fn(async (...args: unknown[]) => ({
    status: true,
    data: { reference: args[4], authorization_url: 'https://pay.test' },
  })),
}));
vi.mock('@/lib/paystack', () => paystack);

import prisma from '@/lib/db';
import { confirmOrderPayment, transitionPaidOrder } from '@/lib/order-integrity';
import { buildPartnerBatch, runEndOfDayPayouts, sendPartnerBatch } from '@/lib/partner-payouts';
import { POST as askCustomer } from '@/app/api/orders/[id]/cancellation/route';
import { PUT as decide } from '@/app/api/admin/cancellations/[id]/route';
import { DELETE as removeRider } from '@/app/api/admin/orders/[id]/assign/route';
import { GET as adminOrders } from '@/app/api/admin/orders/route';
import { GET as finance } from '@/app/api/admin/finance/route';
import { GET as insights } from '@/app/api/admin/insights/route';
import { GET as withdrawals } from '@/app/api/admin/withdrawals/route';
import { GET as riderJobs } from '@/app/api/riders/jobs/route';
import { GET as orderDetail } from '@/app/api/orders/[id]/route';
import { POST as placeOrder } from '@/app/api/orders/route';
import { POST as telemetry } from '@/app/api/telemetry/route';
import {
  authenticatedJsonRequest,
  createCustomer,
  createPaidUnassignedOrder,
  createRider,
} from './helpers';

type Role = 'ADMIN' | 'CUSTOMER' | 'RIDER' | 'PARTNER';
type Person = { id: string; email: string };

async function createUser(role: Role) {
  return prisma.user.create({
    data: {
      fullName: role,
      email: `${role.toLowerCase()}-${crypto.randomUUID()}@example.test`,
      passwordHash: 'unused',
      role,
    },
  });
}

let admin: Person;
let customer: Awaited<ReturnType<typeof createCustomer>>;
let orderId: string;
let shopId: string;

const call = (person: Person, role: Role, body?: unknown, method = 'POST', path = '/x') =>
  authenticatedJsonRequest(
    path,
    { userId: person.id, email: person.email, role },
    body as never,
    method as never
  );
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const theOrder = () => prisma.order.findUniqueOrThrow({ where: { id: orderId } });
const setOrder = (data: object) => prisma.order.update({ where: { id: orderId }, data });

beforeEach(async () => {
  vi.clearAllMocks();
  admin = await createUser('ADMIN');
  customer = await createCustomer();
  orderId = (await createPaidUnassignedOrder(customer.customer.id, 400_000)).id;
  const owner = await createUser('PARTNER');
  shopId = (
    await prisma.partner.create({
      data: {
        businessName: 'Shop',
        ownerName: 'Owner',
        address: '1 Test Street',
        approvalStatus: 'APPROVED',
        bankName: 'Bank',
        bankCode: '001',
        accountNumber: '0123456789',
        accountName: 'Shop',
        userId: owner.id,
      },
    })
  ).id;
});

const ask = async (type: 'CANCEL' | 'REFUND') =>
  askCustomer(
    await call(customer.user, 'CUSTOMER', { type, reason: 'Two shirts came back torn' }),
    params(orderId)
  );
const theRequest = () => prisma.cancellationRequest.findUniqueOrThrow({ where: { orderId } });
const adminDecides = async (body: object) =>
  decide(await call(admin, 'ADMIN', body, 'PUT'), params((await theRequest()).id));
const finishOrder = () => setOrder({ status: 'COMPLETED', partnerId: shopId });
const earning = () =>
  prisma.commission.create({
    data: { orderId, partnerId: shopId, amountKobo: 340_000, amount: 3400 },
  });

describe('cancelling and refunding', () => {
  it('cancels a paid order nobody has picked up, then records the refund', async () => {
    expect((await ask('CANCEL')).status).toBe(201);
    expect((await adminDecides({ action: 'APPROVE' })).status).toBe(200);
    expect((await theOrder()).status).toBe('CANCELLED');
    expect((await theRequest()).status).toBe('APPROVED');

    expect((await adminDecides({ action: 'MARK_REFUNDED', refundReference: 'R1' })).status).toBe(
      200
    );
    expect(await theRequest()).toMatchObject({ status: 'COMPLETED', refundAmount: 4000 });
  });

  it('cancels an unpaid order, with nothing left to refund', async () => {
    await setOrder({ status: 'PENDING', paymentStatus: 'UNPAID' });
    expect((await ask('REFUND')).status).toBe(409);
    expect((await ask('CANCEL')).status).toBe(201);
    expect((await adminDecides({ action: 'APPROVE' })).status).toBe(200);
    expect((await theOrder()).status).toBe('CANCELLED');
    expect((await theRequest()).status).toBe('COMPLETED');
  });

  it('keeps an order cancelled when its old checkout is paid afterwards', async () => {
    await setOrder({ status: 'PENDING', paymentStatus: 'UNPAID' });
    await ask('CANCEL');
    await adminDecides({ action: 'APPROVE' });

    const reference = `late-${crypto.randomUUID()}`;
    const pay = () =>
      confirmOrderPayment(
        { id: orderId, totalKobo: 400_000 },
        { reference, amountKobo: 400_000, status: 'success', eventType: 'charge.success' }
      );
    expect(await pay()).toMatchObject({ ok: true });
    await pay();

    expect(await theOrder()).toMatchObject({ status: 'CANCELLED', paymentStatus: 'PAID' });
    expect((await theRequest()).status).toBe('APPROVED');
  });

  it('stops an unstarted order when its refund is approved, but not one with items out', async () => {
    await ask('REFUND');
    await adminDecides({ action: 'APPROVE' });
    expect((await theOrder()).status).toBe('CANCELLED');

    await prisma.cancellationRequest.deleteMany();
    await setOrder({ status: 'RIDER_ASSIGNED' });
    await ask('REFUND');
    await setOrder({ status: 'IN_CLEANING', partnerId: shopId });
    await adminDecides({ action: 'APPROVE' });
    expect((await theOrder()).status).toBe('IN_CLEANING');
    expect((await adminDecides({ action: 'MARK_REFUNDED' })).status).toBe(409);
  });

  it.each(['PICKED_UP', 'IN_CLEANING', 'OUT_FOR_DELIVERY', 'IN_PROGRESS'])(
    'does not let a customer cancel or be refunded once %s',
    async (status) => {
      await setOrder({ status });
      expect((await ask('CANCEL')).status).toBe(409);
      expect((await ask('REFUND')).status).toBe(409);
    }
  );

  it('holds the shop’s pay while a refund is open, and pays it when declined', async () => {
    await finishOrder();
    await earning();
    expect((await ask('CANCEL')).status).toBe(409);
    expect((await ask('REFUND')).status).toBe(201);

    await runEndOfDayPayouts();
    expect(paystack.initiateTransfer).not.toHaveBeenCalled();

    await adminDecides({ action: 'DECLINE' });
    await runEndOfDayPayouts();
    expect(paystack.initiateTransfer).toHaveBeenCalledTimes(1);
  });

  it('never pays the shop for an order refunded without it', async () => {
    await finishOrder();
    await earning();
    await ask('REFUND');
    await adminDecides({ action: 'APPROVE' });
    expect((await adminDecides({ action: 'MARK_REFUNDED', payShop: false })).status).toBe(200);

    await runEndOfDayPayouts();
    expect(paystack.initiateTransfer).not.toHaveBeenCalled();
    expect((await prisma.commission.findFirstOrThrow({ where: { orderId } })).status).toBe(
      'REJECTED'
    );
  });

  it('takes a disputed order out of a batch that has not been sent', async () => {
    await finishOrder();
    await earning();
    const other = await createPaidUnassignedOrder(customer.customer.id, 200_000);
    await prisma.order.update({
      where: { id: other.id },
      data: { status: 'COMPLETED', partnerId: shopId },
    });
    await prisma.commission.create({
      data: { orderId: other.id, partnerId: shopId, amountKobo: 170_000, amount: 1700 },
    });
    const batch = await buildPartnerBatch(shopId, new Date());
    await ask('REFUND');

    await sendPartnerBatch(batch!.id);

    expect(paystack.initiateTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ amountKobo: 170_000 })
    );
    expect(await prisma.commission.findFirstOrThrow({ where: { orderId } })).toMatchObject({
      status: 'PENDING',
      batchId: null,
    });
  });

  it('says so when the shop has already been paid', async () => {
    await finishOrder();
    await earning();
    await runEndOfDayPayouts();
    await ask('REFUND');
    await adminDecides({ action: 'APPROVE' });
    expect((await adminDecides({ action: 'MARK_REFUNDED', payShop: false })).status).toBe(409);
    expect((await adminDecides({ action: 'MARK_REFUNDED', payShop: true })).status).toBe(200);
  });

  it('lets a customer report a problem after an earlier request was declined, once', async () => {
    await ask('CANCEL');
    await adminDecides({ action: 'DECLINE' });
    expect((await ask('CANCEL')).status).toBe(409);
    await finishOrder();
    expect((await ask('REFUND')).status).toBe(201);
    await adminDecides({ action: 'DECLINE' });
    expect((await ask('REFUND')).status).toBe(409);
  });
});

describe('riders', () => {
  const move = (from: string, to: 'IN_CLEANING' | 'COMPLETED') =>
    transitionPaidOrder({
      orderId,
      currentStatus: from,
      nextStatus: to,
      actorUserId: admin.id,
    });

  it('are paid for each trip, including both by the same rider', async () => {
    const { rider } = await createRider();
    const accepted = { riderId: rider.id, riderAcceptedAt: new Date() };
    const wallet = async () =>
      (await prisma.rider.findUniqueOrThrow({ where: { id: rider.id } })).walletBalanceKobo;
    const start = await wallet();

    await setOrder({ status: 'PICKED_UP', partnerId: shopId, ...accepted });
    await move('PICKED_UP', 'IN_CLEANING');
    expect((await wallet()) - start).toBe(20_000);

    await setOrder({ status: 'OUT_FOR_DELIVERY', ...accepted });
    await Promise.all([
      move('OUT_FOR_DELIVERY', 'COMPLETED'),
      move('OUT_FOR_DELIVERY', 'COMPLETED'),
    ]);
    expect((await wallet()) - start).toBe(40_000);
    expect(
      await prisma.commission.findFirstOrThrow({ where: { orderId, riderId: rider.id } })
    ).toMatchObject({ amountKobo: 40_000, amount: 400 });
  });

  it('can be removed by an admin before the pickup, but not once they have the items', async () => {
    const { rider, user } = await createRider();
    const assigned = { riderId: rider.id, riderAcceptedAt: new Date() };
    await setOrder({ status: 'RIDER_ASSIGNED', ...assigned });
    await prisma.commission.create({
      data: { orderId, riderId: rider.id, amountKobo: 20_000, amount: 200 },
    });
    const remove = async () =>
      removeRider(await call(admin, 'ADMIN', undefined, 'DELETE'), params(orderId));

    expect((await remove()).status).toBe(200);
    expect(await theOrder()).toMatchObject({
      status: 'PAID_UNASSIGNED',
      riderId: null,
      declinedRiderIds: [rider.id],
    });
    expect(await prisma.commission.count({ where: { orderId } })).toBe(0);
    await vi.waitFor(() =>
      expect(email.sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: user.email }))
    );

    await setOrder({ status: 'PICKED_UP', ...assigned });
    expect((await remove()).status).toBe(409);
  });

  it('see who the customer is only after accepting', async () => {
    const { rider, user } = await createRider();
    await setOrder({ pickupAddress: '12 Upu Road, Otukpo' });
    const jobs = async () => (await riderJobs(await call(user, 'RIDER', undefined, 'GET'))).json();
    const detail = async () =>
      (
        await (
          await orderDetail(await call(user, 'RIDER', undefined, 'GET'), params(orderId))
        ).json()
      ).order;

    const open = (await jobs()).jobs.find((job: { id: string }) => job.id === orderId);
    expect(open.pickupAddress).toBe('Upu Road, Otukpo');
    expect(open).not.toHaveProperty('customer');

    await setOrder({ status: 'RIDER_ASSIGNED', riderId: rider.id });
    expect((await jobs()).assignedJobs[0].customer).toBeNull();
    expect(await detail()).toMatchObject({ customer: null, pickupAddress: 'Upu Road, Otukpo' });

    await setOrder({ riderAcceptedAt: new Date() });
    expect((await jobs()).assignedJobs[0].customer.name).toBeTruthy();
    expect(await detail()).toMatchObject({
      customer: { email: customer.user.email },
      pickupAddress: '12 Upu Road, Otukpo',
    });
  });
});

describe('admin screens', () => {
  const get = async (path: string) => call(admin, 'ADMIN', undefined, 'GET', path);

  it('find an order beyond the first page and by its order number', async () => {
    await prisma.order.createMany({
      data: Array.from({ length: 55 }, () => ({
        customerId: customer.customer.id,
        serviceType: 'FUMIGATION',
        totalAmount: 1000,
        createdAt: new Date(Date.now() + 60_000),
      })),
    });
    const list = async (query: string) =>
      (await adminOrders(await get(`/api/admin/orders?${query}`))).json();

    const first = await list('page=1');
    expect(first.orders).toHaveLength(50);
    expect(first.total).toBeGreaterThanOrEqual(56);
    expect(first.orders.some((o: { id: string }) => o.id === orderId)).toBe(false);

    const number = encodeURIComponent(`Order #${orderId.slice(-6).toUpperCase()}`);
    expect((await list(`q=${number}`)).orders.map((o: { id: string }) => o.id)).toEqual([orderId]);
    expect((await list('paymentStatus=PAID')).total).toBe(1);
  });

  it('add up money over every order, leaving out unpaid ones', async () => {
    const totals = async () => (await finance(await get('/api/admin/finance'))).json();
    const before = await totals();
    await prisma.order.create({
      data: { customerId: customer.customer.id, serviceType: 'LAUNDRY', totalAmount: 9999 },
    });
    expect((await totals()).paidRevenue).toBe(before.paidRevenue);

    await finishOrder();
    await earning();
    await prisma.cancellationRequest.create({
      data: {
        orderId,
        customerId: customer.customer.id,
        type: 'REFUND',
        reason: 'x',
        status: 'COMPLETED',
        refundAmount: 1500,
      },
    });
    expect(await totals()).toMatchObject({
      refunds: before.refunds + 1500,
      netRevenue: before.netRevenue - 1500,
      owedToShops: before.owedToShops + 3400,
    });
  });

  it('show where to send a rider’s withdrawal', async () => {
    const { rider } = await createRider();
    await prisma.rider.update({
      where: { id: rider.id },
      data: { bankName: 'GTBank', accountNumber: '0123456789', accountName: 'Test Rider' },
    });
    await prisma.withdrawalRequest.create({ data: { riderId: rider.id, amount: 200 } });
    const body = await (await withdrawals(await get('/api/admin/withdrawals'))).json();
    expect(body.withdrawals[0].rider).toMatchObject({
      bankName: 'GTBank',
      accountNumber: '0123456789',
      accountName: 'Test Rider',
    });
  });

  it('count booking steps from customers only, and errors from any page', async () => {
    const send = async (person: Person, role: Role, body: object) =>
      (await telemetry(await call(person, role, body))).status;
    const read = async () => (await insights(await get('/api/admin/insights?days=7'))).json();
    const before = (await read()).funnel.STARTED;

    expect(await send(customer.user, 'CUSTOMER', { type: 'checkout', step: 'STARTED' })).toBe(204);
    expect(await send(admin, 'ADMIN', { type: 'checkout', step: 'STARTED' })).toBe(401);
    expect(await send(admin, 'ADMIN', { type: 'error', path: '/admin/orders' })).toBe(204);
    expect(await send(admin, 'ADMIN', { type: 'other' })).toBe(400);

    const after = await read();
    expect(after.funnel.STARTED).toBe(before + 1);
    expect(after.errors).toContainEqual(
      expect.objectContaining({ source: 'Page', label: '/admin/orders' })
    );
  });
});

describe('small orders', () => {
  it('need ₦4,000 for home pickup and nothing for drop-off', async () => {
    const itemName = `Shirt ${crypto.randomUUID()}`;
    await prisma.pricing.create({
      data: { serviceType: 'LAUNDRY', itemName, unitPrice: 1000, unitPriceKobo: 100_000 },
    });
    const order = async (pickupOption: string, quantity: number) =>
      placeOrder(
        await call(customer.user, 'CUSTOMER', {
          serviceType: 'LAUNDRY',
          pickupOption,
          pickupAddress: '12 Test Street',
          deliveryAddress: '12 Test Street',
          items: [{ itemName, quantity }],
        })
      );

    const refused = await order('HOME_PICKUP', 3);
    expect(refused.status).toBe(400);
    expect((await refused.json()).error).toContain('₦4,000');
    expect((await order('HOME_PICKUP', 4)).status).toBe(201);
    expect((await order('PARTNER_DROPOFF', 1)).status).toBe(201);
  });
});
