import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { partnerPayoutFromOrder } from '@/lib/commission-rates';

export const dynamic = 'force-dynamic';

/**
 * GET /api/partner/earnings - what the partner has earned and been paid.
 *
 * Earnings accrue from delivered (COMPLETED) orders only. Payment status comes
 * from the payout ledger (Commission rows with a partnerId), which is only
 * marked PAID by a successful Paystack transfer — never from an estimate.
 */
export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['PARTNER']);
  if (!auth.ok) return auth.response;

  try {
    const partner = await prisma.partner.findUnique({
      where: { userId: auth.session.userId },
      select: { id: true },
    });
    if (!partner) {
      return NextResponse.json({ error: 'Partner not found' }, { status: 404 });
    }

    const [orders, payouts] = await Promise.all([
      prisma.order.findMany({
        where: { partnerId: partner.id, status: 'COMPLETED' },
        select: {
          id: true,
          serviceType: true,
          totalAmount: true,
          totalKobo: true,
          createdAt: true,
          updatedAt: true,
          customer: { select: { user: { select: { fullName: true } } } },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      prisma.commission.findMany({
        where: { partnerId: partner.id },
        select: {
          id: true,
          orderId: true,
          amountKobo: true,
          amount: true,
          status: true,
          paidAt: true,
          payoutReference: true,
          payoutFailureReason: true,
        },
      }),
    ]);

    const payoutByOrder = new Map(payouts.map((p) => [p.orderId, p]));

    const completedOrders = orders.map((order) => {
      const payout = payoutByOrder.get(order.id);
      // Refunded to the customer, so the shop is not paid for it.
      const refunded = payout?.status === 'REJECTED';
      const earnedKobo = refunded
        ? 0
        : payout?.amountKobo && payout.amountKobo > 0
          ? payout.amountKobo
          : partnerPayoutFromOrder(order.totalKobo, order.totalAmount);

      return {
        id: order.id,
        serviceType: order.serviceType,
        customerName: order.customer?.user.fullName ?? 'Customer',
        completedAt: order.updatedAt,
        earnedKobo,
        paymentStatus: refunded ? 'REFUNDED' : payout?.status === 'PAID' ? 'PAID' : 'AWAITING',
        paidAt: payout?.paidAt ?? null,
        payoutFailed: !refunded && Boolean(payout?.payoutFailureReason),
      };
    });

    // Orders completed before the payout ledger existed still count as earned,
    // with no payout row, so they correctly sit in "awaiting payment".
    const totalEarnedKobo = completedOrders.reduce((sum, o) => sum + o.earnedKobo, 0);
    const paidKobo = completedOrders
      .filter((o) => o.paymentStatus === 'PAID')
      .reduce((sum, o) => sum + o.earnedKobo, 0);

    return NextResponse.json(
      {
        available: true,
        totalEarnedKobo,
        paidKobo,
        awaitingPaymentKobo: totalEarnedKobo - paidKobo,
        completedOrders: completedOrders.map((o) => ({
          ...o,
          earnedAmount: o.earnedKobo / 100,
          paidAt: o.paidAt,
        })),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Partner earnings error:', error);
    return NextResponse.json({ error: 'Failed to load earnings' }, { status: 500 });
  }
}
