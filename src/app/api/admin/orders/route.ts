import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';

const PAGE_SIZE = 50;

/**
 * GET /api/admin/orders - Get all orders (admin only), paginated.
 * Query params: page (1-based, default 1), status, serviceType, paymentStatus,
 * q (customer name or email, order number, or service)
 */
export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = request.nextUrl;
    const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10) || 1);
    const status = searchParams.get('status') ?? undefined;
    const serviceType = searchParams.get('serviceType') ?? undefined;

    const paymentStatus = searchParams.get('paymentStatus') ?? undefined;
    // Order numbers are shown as "Order #ABC123": the end of the id.
    const q = (searchParams.get('q') ?? '').trim().slice(0, 100);
    const contains = { contains: q, mode: 'insensitive' as const };

    const where: Prisma.OrderWhereInput = {
      ...(q
        ? {
            OR: [
              { customer: { user: { OR: [{ fullName: contains }, { email: contains }] } } },
              { id: { ...contains, contains: q.replace(/^(order\s*)?#?\s*/i, '') || q } },
              { serviceType: { ...contains, contains: q.replace(/\s+/g, '_') } },
            ],
          }
        : {}),
      ...(paymentStatus ? { paymentStatus } : {}),
      ...(status ? { status } : {}),
      ...(serviceType ? { serviceType } : {}),
    };

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: {
          customer: {
            include: {
              user: { select: { fullName: true, email: true, phone: true } },
            },
          },
          items: true,
          rider: { select: { user: { select: { fullName: true } } } },
          partner: { select: { id: true, businessName: true } },
          // The partner earning for this order: PENDING means unpaid, PAID means
          // a Paystack transfer has settled it. Drives the admin Pay button.
          commissions: {
            where: { partnerId: { not: null } },
            select: {
              partnerId: true,
              amountKobo: true,
              status: true,
              paidAt: true,
              batchId: true,
            },
          },
          certificate: true,
          // An open refund request puts the shop's payout on hold.
          cancellation: { select: { status: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      prisma.order.count({ where }),
    ]);

    return NextResponse.json({ orders, total, page, pageSize: PAGE_SIZE }, { status: 200 });
  } catch (error: any) {
    console.error('Get orders error:', error);
    return NextResponse.json({ error: 'Failed to fetch orders' }, { status: 500 });
  }
}
