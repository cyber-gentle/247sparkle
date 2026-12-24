import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/finance - money totals over every order, in naira.
 *
 * Added up in the database: the orders list is paged, so totals worked out from
 * it would only cover the page that was loaded.
 */
export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const [paid, refunded, owedToShops, wallets, withdrawals] = await Promise.all([
      prisma.order.aggregate({
        where: { paymentStatus: 'PAID' },
        _sum: { totalAmount: true },
        _count: { _all: true },
      }),
      prisma.cancellationRequest.aggregate({
        where: { status: 'COMPLETED', order: { paymentStatus: 'PAID' } },
        _sum: { refundAmount: true },
        _count: { refundAmount: true },
      }),
      prisma.commission.aggregate({
        where: { partnerId: { not: null }, status: 'PENDING', order: { status: 'COMPLETED' } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
      prisma.rider.aggregate({ _sum: { walletBalanceKobo: true } }),
      // Taken out of the wallet when requested, but not yet sent.
      prisma.withdrawalRequest.aggregate({
        where: { status: 'PENDING' },
        _sum: { amount: true },
        _count: { _all: true },
      }),
    ]);

    const paidRevenue = paid._sum.totalAmount ?? 0;
    const refunds = refunded._sum.refundAmount ?? 0;
    const pendingWithdrawals = withdrawals._sum.amount ?? 0;
    return NextResponse.json(
      {
        paidRevenue,
        paidOrders: paid._count._all,
        refunds,
        refundCount: refunded._count.refundAmount,
        netRevenue: paidRevenue - refunds,
        owedToShops: owedToShops._sum.amount ?? 0,
        shopOrders: owedToShops._count._all,
        owedToRiders: (wallets._sum.walletBalanceKobo ?? 0) / 100 + pendingWithdrawals,
        withdrawalRequests: withdrawals._count._all,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Admin finance error:', error);
    return NextResponse.json({ error: 'Failed to load finance totals' }, { status: 500 });
  }
}
