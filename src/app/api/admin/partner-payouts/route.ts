import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { NO_OPEN_REQUEST } from '@/lib/cancellations';
import {
  PayoutError,
  reconcileOpenBatches,
  runEndOfDayPayouts,
  sendPartnerBatch,
} from '@/lib/partner-payouts';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/partner-payouts - payout batches plus what is still owed.
 *
 * "Outstanding" is the money for completed orders that no batch has settled
 * yet; it is what tonight's end-of-day run will pay.
 */
export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const [unpaidBatches, paidBatches, outstanding, partners] = await Promise.all([
      // Unpaid batches are listed in full: money still owed must not scroll
      // off the end of a "most recent" list.
      prisma.partnerPayoutBatch.findMany({
        where: { status: { not: 'PAID' } },
        orderBy: { createdAt: 'desc' },
        include: { partner: { select: { businessName: true } } },
      }),
      prisma.partnerPayoutBatch.findMany({
        where: { status: 'PAID' },
        orderBy: { createdAt: 'desc' },
        take: 30,
        include: { partner: { select: { businessName: true } } },
      }),
      prisma.commission.groupBy({
        by: ['partnerId'],
        where: {
          partnerId: { not: null },
          status: 'PENDING',
          batchId: null,
          order: { status: 'COMPLETED', ...NO_OPEN_REQUEST },
        },
        _sum: { amountKobo: true },
        _count: { _all: true },
      }),
      prisma.partner.findMany({
        where: { approvalStatus: 'APPROVED' },
        select: { id: true, businessName: true },
      }),
    ]);

    const nameById = new Map(partners.map((p) => [p.id, p.businessName]));

    return NextResponse.json(
      {
        outstanding: outstanding
          .filter((row) => row.partnerId)
          .map((row) => ({
            partnerId: row.partnerId,
            businessName: nameById.get(row.partnerId!) ?? 'Partner',
            amountKobo: row._sum.amountKobo ?? 0,
            orderCount: row._count._all,
          }))
          .sort((a, b) => b.amountKobo - a.amountKobo),
        batches: [...unpaidBatches, ...paidBatches].map((batch) => ({
          id: batch.id,
          partnerId: batch.partnerId,
          businessName: batch.partner.businessName,
          batchDate: batch.batchDate,
          amountKobo: batch.amountKobo,
          orderCount: batch.orderCount,
          status: batch.status,
          failureReason: batch.failureReason,
          paidAt: batch.paidAt,
        })),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Admin partner payouts error:', error);
    return NextResponse.json({ error: 'Failed to load payouts' }, { status: 500 });
  }
}

const runSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('RUN_NOW'),
    day: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  }),
  z.object({ action: z.literal('RECONCILE') }),
  z.object({ action: z.literal('RETRY_BATCH'), batchId: z.string().min(1) }),
]);

/**
 * POST /api/admin/partner-payouts - pay today's completed orders now, retry one
 * unpaid batch, or reconcile batches still waiting on Paystack. All idempotent.
 */
export async function POST(request: NextRequest) {
  const limited = await rateLimitRequest(request, 'admin-mutation', RATE_LIMIT_POLICIES.mutation);
  if (limited) return limited;

  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const input = runSchema.parse(await request.json());

    if (input.action === 'RETRY_BATCH') {
      const { state } = await sendPartnerBatch(input.batchId, auth.session.userId);
      return NextResponse.json({ state }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (input.action === 'RECONCILE') {
      // An admin nudging a stuck batch is releasing money; record them.
      const reconciled = await reconcileOpenBatches(auth.session.userId);
      return NextResponse.json({ reconciled }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const runDate = input.day ? new Date(`${input.day}T12:00:00Z`) : new Date();
    const { batchDate, result } = await runEndOfDayPayouts(runDate, auth.session.userId);
    return NextResponse.json(
      { batchDate: batchDate.toISOString().slice(0, 10), ...result },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
    }
    if (error instanceof PayoutError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Admin payout run error:', error);
    return NextResponse.json({ error: 'Payout run failed' }, { status: 500 });
  }
}
