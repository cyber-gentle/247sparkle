import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { acceptRiderOffer, declineRiderOffer } from '@/lib/rider-routing';

const respondSchema = z.object({
  action: z.enum(['ACCEPT', 'DECLINE']),
  reason: z.string().trim().max(200).optional(),
});

/**
 * PUT /api/riders/jobs/[id]/respond - Answer a job that was offered to this
 * rider (by an admin, or automatically for the return trip).
 *
 * The order does not move until the rider accepts. Declining, or not
 * answering in time, passes the job to the next rider on duty.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimitRequest(request, 'rider-assignment', RATE_LIMIT_POLICIES.mutation);
  if (limited) return limited;

  const auth = await requireRole(request, ['RIDER']);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const { action, reason } = respondSchema.parse(await request.json());
    const userId = auth.session.userId;

    const rider = await prisma.rider.findUnique({ where: { userId } });
    if (!rider) {
      return NextResponse.json({ error: 'Rider not found' }, { status: 404 });
    }
    if (rider.approvalStatus !== 'APPROVED') {
      return NextResponse.json({ error: 'Rider not approved to accept jobs' }, { status: 403 });
    }

    if (action === 'ACCEPT') {
      const accepted = await acceptRiderOffer({
        orderId: id,
        riderId: rider.id,
        actorUserId: userId,
      });
      if (!accepted) {
        return NextResponse.json(
          { error: 'This job is no longer waiting for your answer' },
          { status: 409 }
        );
      }
      return NextResponse.json({ message: 'Job accepted', order: accepted });
    }

    const result = await declineRiderOffer({
      orderId: id,
      riderId: rider.id,
      actorUserId: userId,
      reason,
    });
    if (!result.declined) {
      return NextResponse.json(
        { error: 'This job is no longer waiting for your answer' },
        { status: 409 }
      );
    }
    return NextResponse.json({ message: 'Job declined' });
  } catch (error: unknown) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Validation failed', details: error.issues },
        { status: 400 }
      );
    }
    console.error('Rider respond error:', error);
    return NextResponse.json({ error: 'Failed to respond to job' }, { status: 500 });
  }
}
