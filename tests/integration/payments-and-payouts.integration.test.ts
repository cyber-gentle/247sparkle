import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** A stand-in for Paystack that keeps its rules: one use per reference, 16-50 characters. */
const paystack = vi.hoisted(() => ({
  charges: new Map<string, { status: string; amount: number }>(),
  transfers: new Map<string, { status: string; amount: number }>(),
  nextTransfer: 'success' as string,
  loseReply: false,
}));

vi.mock('@/lib/paystack', () => {
  const notFound = () =>
    Object.assign(new Error('reference not found'), { code: 'PAYSTACK_NOT_FOUND' });
  return {
    initializePayment: vi.fn(async (_email, amount, _meta, _callback, reference) => {
      paystack.charges.set(reference, { status: 'abandoned', amount });
      return {
        status: true,
        data: { authorization_url: `https://paystack.test/${reference}`, reference },
      };
    }),
    verifyPayment: vi.fn(async (reference: string) => {
      const charge = paystack.charges.get(reference);
      if (!charge) throw notFound();
      return { status: true, data: { ...charge, reference, currency: 'NGN' } };
    }),
    createTransferRecipient: vi.fn(async () => ({ data: { recipient_code: 'RCP_1' } })),
    initiateTransfer: vi.fn(async ({ amountKobo, reference }) => {
      if (!/^[a-z0-9_-]{16,50}$/.test(reference)) throw new Error('Invalid transfer reference');
      if (paystack.transfers.has(reference)) throw new Error('Duplicate transfer reference');
      if (paystack.nextTransfer === 'refuse') throw new Error('Insufficient balance');
      paystack.transfers.set(reference, { status: paystack.nextTransfer, amount: amountKobo });
      if (paystack.loseReply) throw new Error('socket hang up');
      return { data: { status: paystack.nextTransfer, reference, transfer_code: 'TRF_1' } };
    }),
    verifyTransfer: vi.fn(async (reference: string) => {
      const transfer = paystack.transfers.get(reference);
      if (!transfer) throw notFound();
      return { data: { ...transfer, reference, transfer_code: 'TRF_1' } };
    }),
  };
});
vi.mock('@/lib/email', () => ({
  sendEmail: vi.fn(async () => ({ delivered: true })),
  isEmailConfigured: () => true,
}));

import prisma from '@/lib/db';
import {
  initiatePartnerPayout,
  reconcileOpenBatches,
  runEndOfDayPayouts,
} from '@/lib/partner-payouts';
import { POST as pay } from '@/app/api/orders/[id]/pay/route';
import { POST as cronPayouts } from '@/app/api/cron/partner-payouts/route';
import { POST as webhook } from '@/app/api/payment/webhook/route';
import { authenticatedJsonRequest, createCustomer } from './helpers';

function sendWebhook(event: string, data: Record<string, unknown>) {
  process.env.PAYSTACK_SECRET_KEY = 'integration-secret';
  const body = JSON.stringify({ event, data });
  return webhook(
    new NextRequest('http://localhost:4028/api/payment/webhook', {
      method: 'POST',
      body,
      headers: {
        'x-paystack-signature': crypto
          .createHmac('sha512', 'integration-secret')
          .update(body)
          .digest('hex'),
      },
    })
  );
}

/** Money that reached, or may still reach, the partner. */
function sentKobo() {
  return [...paystack.transfers.values()]
    .filter((t) => ['success', 'pending'].includes(t.status))
    .reduce((sum, t) => sum + t.amount, 0);
}

beforeEach(() => {
  paystack.charges.clear();
  paystack.transfers.clear();
  paystack.nextTransfer = 'success';
  paystack.loseReply = false;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('paying for an order after an attempt that did not work', () => {
  async function unpaidOrder() {
    const { user, customer } = await createCustomer();
    const order = await prisma.order.create({
      data: {
        customerId: customer.id,
        serviceType: 'LAUNDRY',
        totalAmount: 1500,
        totalKobo: 150_000,
        paystackReference: `sparkle_${'a'.repeat(32)}`,
      },
    });
    // The attempt being retried was made a while ago.
    await prisma.$executeRaw`UPDATE orders SET "updatedAt" = now() - interval '1 hour' WHERE id = ${order.id}`;
    const tryToPay = async () =>
      pay(
        await authenticatedJsonRequest(`/api/orders/${order.id}/pay`, {
          userId: user.id,
          email: user.email,
          role: 'CUSTOMER',
        }),
        { params: Promise.resolve({ id: order.id }) }
      );
    const reload = () => prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    return { order, tryToPay, reload, oldReference: order.paystackReference! };
  }
  const paid = (reference: string) =>
    sendWebhook('charge.success', {
      reference,
      amount: 150_000,
      currency: 'NGN',
      status: 'success',
    });

  it('opens a new checkout after an abandoned one, and paying it settles the order', async () => {
    const { tryToPay, reload, oldReference } = await unpaidOrder();
    paystack.charges.set(oldReference, { status: 'abandoned', amount: 150_000 });

    const response = await tryToPay();
    const { reference } = await response.json();

    expect(response.status).toBe(200);
    expect(reference).not.toBe(oldReference);
    await paid(reference);
    expect(await reload()).toMatchObject({ paymentStatus: 'PAID', paystackReference: reference });
  });

  it('still credits the order when the customer pays in the old checkout tab', async () => {
    const { tryToPay, reload, oldReference } = await unpaidOrder();
    paystack.charges.set(oldReference, { status: 'abandoned', amount: 150_000 });
    await tryToPay();

    await paid(oldReference);

    expect(await reload()).toMatchObject({
      paymentStatus: 'PAID',
      paystackReference: oldReference,
    });
  });

  it('flags a second payment instead of ignoring it, and only once', async () => {
    const { order, tryToPay, oldReference } = await unpaidOrder();
    paystack.charges.set(oldReference, { status: 'abandoned', amount: 150_000 });
    const { reference } = await (await tryToPay()).json();

    await paid(oldReference);
    await paid(reference);
    await paid(reference);

    const count = (action: string) =>
      prisma.auditLog.count({ where: { action, entityId: order.id } });
    expect(await count('PAYMENT_CONFIRMED')).toBe(1);
    expect(await count('DUPLICATE_PAYMENT_RECEIVED')).toBe(1);
  });

  it('opens one checkout when the button is pressed twice at once', async () => {
    const { tryToPay } = await unpaidOrder();
    const statuses = (await Promise.all([tryToPay(), tryToPay()])).map((r) => r.status);
    // The second click is either told to wait or handed the same checkout.
    expect(statuses).toContain(200);
    expect((await tryToPay()).status).toBe(200);
    expect(paystack.charges.size).toBe(1);
  });
});

describe('paying partners', () => {
  const EARNED = 85_000;

  async function partnerWithOrders(count: number) {
    const id = crypto.randomUUID();
    const partner = await prisma.partner.create({
      data: {
        businessName: 'Test Shop',
        ownerName: 'Owner',
        address: '1 Test Street',
        approvalStatus: 'APPROVED',
        bankName: 'GTBank',
        bankCode: '058',
        accountNumber: '0123456789',
        accountName: 'TEST SHOP',
        user: {
          create: {
            fullName: 'Owner',
            email: `partner-${id}@example.test`,
            passwordHash: 'unused',
            role: 'PARTNER',
          },
        },
      },
    });
    const { customer } = await createCustomer();
    const orders = [];
    for (let i = 0; i < count; i += 1) {
      orders.push(
        await prisma.order.create({
          data: {
            customerId: customer.id,
            partnerId: partner.id,
            serviceType: 'LAUNDRY',
            status: 'COMPLETED',
            paymentStatus: 'PAID',
            totalAmount: 1000,
            totalKobo: 100_000,
            commissions: { create: { partnerId: partner.id, amount: 850, amountKobo: EARNED } },
          },
        })
      );
    }
    return { partner, orders };
  }
  const paidCount = () => prisma.commission.count({ where: { status: 'PAID' } });
  const theBatch = () => prisma.partnerPayoutBatch.findFirstOrThrow();

  it('settles a batch of several orders with one transfer', async () => {
    await partnerWithOrders(3);
    const { result } = await runEndOfDayPayouts();
    expect(result).toMatchObject({ created: 1, paid: 1, failed: 0 });
    expect(await paidCount()).toBe(3);
    expect(paystack.transfers.size).toBe(1);
    expect(sentKobo()).toBe(3 * EARNED);
  });

  it('settles a pending batch from the webhook', async () => {
    await partnerWithOrders(2);
    paystack.nextTransfer = 'pending';
    await runEndOfDayPayouts();
    expect(await paidCount()).toBe(0);

    const { reference } = await theBatch();
    expect((await sendWebhook('transfer.success', { reference })).status).toBe(200);

    expect(await paidCount()).toBe(2);
    expect((await theBatch()).status).toBe('PAID');
  });

  it('retries a refused batch on the next run and pays it once', async () => {
    await partnerWithOrders(2);
    paystack.nextTransfer = 'refuse';
    await runEndOfDayPayouts();
    expect(await theBatch()).toMatchObject({
      status: 'FAILED',
      failureReason: 'Insufficient balance',
    });

    paystack.nextTransfer = 'success';
    expect((await runEndOfDayPayouts()).result).toMatchObject({ retried: 1, paid: 1 });
    await runEndOfDayPayouts();

    expect(await paidCount()).toBe(2);
    expect(sentKobo()).toBe(2 * EARNED);
  });

  it('recovers a batch left with one of the old over-long references', async () => {
    const { partner } = await partnerWithOrders(1);
    paystack.nextTransfer = 'refuse';
    await runEndOfDayPayouts();
    await prisma.partnerPayoutBatch.updateMany({
      data: { reference: `partner-batch-${partner.id}-2026-12-19-1797720962000` },
    });

    paystack.nextTransfer = 'success';
    await runEndOfDayPayouts();
    expect((await theBatch()).status).toBe('PAID');
  });

  it('does not pay again when the money went out but the reply was lost', async () => {
    await partnerWithOrders(2);
    paystack.loseReply = true;
    await runEndOfDayPayouts();
    expect((await theBatch()).status).toBe('FAILED');

    paystack.loseReply = false;
    expect(await reconcileOpenBatches()).toEqual({ checked: 1, settled: 1 });
    await runEndOfDayPayouts();
    expect(paystack.transfers.size).toBe(1);
    expect(await paidCount()).toBe(2);
  });

  it('sends a new transfer after Paystack reports the first one failed', async () => {
    await partnerWithOrders(2);
    paystack.nextTransfer = 'pending';
    await runEndOfDayPayouts();
    const { reference } = await theBatch();
    paystack.transfers.get(reference!)!.status = 'failed';
    await sendWebhook('transfer.failed', { reference });
    expect(await theBatch()).toMatchObject({ status: 'FAILED', reference: null });

    paystack.nextTransfer = 'success';
    await runEndOfDayPayouts();
    expect(await paidCount()).toBe(2);
    expect(sentKobo()).toBe(2 * EARNED);
  });

  it('refuses to pay one order on its own while a batch is paying it', async () => {
    const { orders } = await partnerWithOrders(2);
    paystack.nextTransfer = 'pending';
    await runEndOfDayPayouts();
    await expect(initiatePartnerPayout(orders[0].id)).rejects.toMatchObject({ status: 409 });
    expect(paystack.transfers.size).toBe(1);
  });

  it('keeps an order out of the batch while its own transfer is pending', async () => {
    const { orders } = await partnerWithOrders(2);
    paystack.nextTransfer = 'pending';
    await initiatePartnerPayout(orders[0].id);
    await runEndOfDayPayouts();
    expect((await theBatch()).orderCount).toBe(1);
    expect(sentKobo()).toBe(2 * EARNED);
  });

  it('leaves out an order that was already paid individually when retrying its batch', async () => {
    const { orders } = await partnerWithOrders(2);
    paystack.nextTransfer = 'refuse';
    await runEndOfDayPayouts();
    // What the old "Pay this partner" button could do.
    await prisma.commission.updateMany({
      where: { orderId: orders[0].id },
      data: { status: 'PAID', payoutReference: 'individually-paid-1' },
    });

    paystack.nextTransfer = 'success';
    await runEndOfDayPayouts();
    expect(sentKobo()).toBe(EARNED);
    expect(await paidCount()).toBe(2);
  });

  describe('the scheduled run', () => {
    const DAY_MS = 24 * 60 * 60 * 1000;

    async function scheduledRun() {
      process.env.CRON_SECRET = 'integration-cron-secret';
      const response = await cronPayouts(
        new NextRequest('http://localhost:4028/api/cron/partner-payouts', {
          method: 'POST',
          headers: { 'x-cron-secret': 'integration-cron-secret' },
        })
      );
      expect(response.status).toBe(200);
      return response.json();
    }
    const completedDaysAgo = (days: number) =>
      prisma.$executeRaw`UPDATE orders SET "updatedAt" = ${new Date(Date.now() - days * DAY_MS)}`;

    it('pays yesterday’s orders once, however often it is called', async () => {
      await partnerWithOrders(2);
      await completedDaysAgo(1);
      expect(await scheduledRun()).toMatchObject({
        batchDate: new Date(Date.now() - DAY_MS).toISOString().slice(0, 10),
        paid: 1,
      });
      expect(await scheduledRun()).toMatchObject({ paid: 0, failed: 0 });
      expect(sentKobo()).toBe(2 * EARNED);
    });

    it('waits for the day to finish before paying it', async () => {
      await partnerWithOrders(1);
      await scheduledRun();
      expect(paystack.transfers.size).toBe(0);
    });

    it('catches up after days without a run', async () => {
      await partnerWithOrders(2);
      await completedDaysAgo(4);
      await scheduledRun();
      expect(await paidCount()).toBe(2);
    });

    it('retries a failed payout once a day, not on every call', async () => {
      await partnerWithOrders(1);
      await completedDaysAgo(1);
      paystack.nextTransfer = 'refuse';
      expect(await scheduledRun()).toMatchObject({ failed: 1 });
      paystack.nextTransfer = 'success';
      expect(await scheduledRun()).toMatchObject({ retried: 0, failed: 0 });
      expect(await paidCount()).toBe(0);

      await prisma.$executeRaw`UPDATE partner_payout_batches SET "updatedAt" = ${new Date(Date.now() - DAY_MS)}`;
      expect(await scheduledRun()).toMatchObject({ retried: 1, paid: 1 });
      expect(sentKobo()).toBe(EARNED);
    });
  });

  it('never pays more than is owed when everything runs at once', async () => {
    const { orders } = await partnerWithOrders(3);
    await Promise.allSettled([
      runEndOfDayPayouts(),
      runEndOfDayPayouts(),
      initiatePartnerPayout(orders[0].id),
      initiatePartnerPayout(orders[0].id),
    ]);
    expect(sentKobo()).toBeLessThanOrEqual(3 * EARNED);

    // Whatever lost the race is picked up by later runs, and still only once.
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await runEndOfDayPayouts(tomorrow);
    expect(sentKobo()).toBe(3 * EARNED);
    expect(await paidCount()).toBe(3);
  });
});
