import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { CHECKOUT_STEPS, checkoutAction, ERROR_ACTIONS, TELEMETRY_ENTITY } from '@/lib/telemetry';

export const dynamic = 'force-dynamic';

const PERIODS = [7, 30, 90];

/** GET /api/admin/insights?days=30 - the booking funnel, and recent errors. */
export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const asked = Number(request.nextUrl.searchParams.get('days'));
    const days = PERIODS.includes(asked) ? asked : 30;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const [steps, ordersPlaced, ordersPaid, errors] = await Promise.all([
      prisma.auditLog.groupBy({
        by: ['action'],
        where: {
          entityType: TELEMETRY_ENTITY,
          action: { in: CHECKOUT_STEPS.map(checkoutAction) },
          createdAt: { gte: since },
        },
        _count: { _all: true },
      }),
      prisma.order.count({ where: { createdAt: { gte: since } } }),
      prisma.order.count({ where: { createdAt: { gte: since }, paymentStatus: 'PAID' } }),
      prisma.auditLog.groupBy({
        by: ['action', 'entityId'],
        where: {
          entityType: TELEMETRY_ENTITY,
          action: { in: [...ERROR_ACTIONS] },
          createdAt: { gte: since },
        },
        _count: { _all: true },
        _max: { createdAt: true },
        orderBy: { _max: { createdAt: 'desc' } },
        take: 50,
      }),
    ]);

    const count = new Map(steps.map((step) => [step.action, step._count._all]));
    return NextResponse.json(
      {
        days,
        funnel: {
          ...Object.fromEntries(
            CHECKOUT_STEPS.map((step) => [step, count.get(checkoutAction(step)) ?? 0])
          ),
          ORDER_PLACED: ordersPlaced,
          PAID: ordersPaid,
        },
        errors: errors.map((error) => ({
          source: error.action === 'PAGE_ERROR' ? 'Page' : 'Server',
          label: error.entityId ?? 'unknown',
          count: error._count._all,
          lastSeen: error._max.createdAt,
        })),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Admin insights error:', error);
    return NextResponse.json({ error: 'Failed to load insights' }, { status: 500 });
  }
}
