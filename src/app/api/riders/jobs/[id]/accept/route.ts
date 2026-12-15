import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { assignRiderToPaidOrder } from '@/lib/order-integrity';
import { notifyOrderStatusChange } from '@/lib/order-notifications';
import { formatOrderNumber } from '@/lib/order-utils';
import { RIDER_TASK_FEE_NAIRA } from '@/lib/commission-rates';

const acceptJobSchema = z.object({
  orderId: z.string(),
});

/**
 * POST /api/riders/jobs/[id]/accept - Accept a job
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limited = await rateLimitRequest(request, 'rider-assignment', RATE_LIMIT_POLICIES.mutation);
  if (limited) return limited;

  const auth = await requireRole(request, ['RIDER']);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const userId = auth.session.userId;

    const body = await request.json();
    const { orderId } = acceptJobSchema.parse(body);

    // Verify the job ID matches the URL parameter
    if (id !== orderId) {
      return NextResponse.json({ error: 'Invalid job ID' }, { status: 400 });
    }

    // Get rider
    const rider = await prisma.rider.findUnique({
      where: { userId },
    });

    if (!rider) {
      return NextResponse.json({ error: 'Rider not found' }, { status: 404 });
    }

    // Check if rider is approved
    if (rider.approvalStatus !== 'APPROVED') {
      return NextResponse.json(
        {
          error: 'Rider not approved to accept jobs',
          code: 'RIDER_NOT_APPROVED',
          approvalStatus: rider.approvalStatus,
          verificationStatus: rider.verificationStatus,
          // The dashboard uses this to explain itself rather than showing a
          // bare "not approved" that reads like a bug.
          verificationReason: rider.verificationReason,
        },
        { status: 403 }
      );
    }

    // If rider is approved but currently OFF_DUTY, automatically activate them to WORKING upon accepting a job
    if (rider.availabilityStatus !== 'WORKING') {
      await prisma.rider.update({
        where: { id: rider.id },
        data: { availabilityStatus: 'WORKING' },
      });
    }

    const updatedOrder = await assignRiderToPaidOrder({
      orderId,
      riderId: rider.id,
      actorUserId: userId,
      // Taking a job from the open list is accepting it.
      accepted: true,
    });

    if (!updatedOrder) {
      return NextResponse.json({ error: 'Order is no longer available' }, { status: 409 });
    }

    // Best-effort customer notification; never fails an accepted job.
    await notifyOrderStatusChange(orderId, 'RIDER_ASSIGNED');

    return NextResponse.json(
      {
        message: 'Job accepted successfully',
        order: {
          id: updatedOrder.id,
          orderNumber: formatOrderNumber(updatedOrder.id),
          status: updatedOrder.status,
          taskFee: RIDER_TASK_FEE_NAIRA,
          customer: {
            name: updatedOrder.customer?.user.fullName,
            phone: updatedOrder.customer?.user.phone,
            address: updatedOrder.deliveryAddress,
          },
        },
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('Accept job error:', error);

    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Validation failed', details: error.issues },
        { status: 400 }
      );
    }

    return NextResponse.json({ error: 'Failed to accept job' }, { status: 500 });
  }
}
