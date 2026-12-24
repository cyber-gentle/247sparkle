import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { formatOrderNumber } from '@/lib/order-utils';
import { RIDER_TASK_FEE_NAIRA } from '@/lib/commission-rates';
import { addressArea } from '@/lib/address-area';

// Laundry jobs the assigned rider still needs to act on. COMPLETED/CANCELLED
// and later-stage partner work is history, not an actionable job.
const RIDER_ACTIVE_STATUSES = ['RIDER_ASSIGNED', 'PICKED_UP', 'IN_CLEANING', 'OUT_FOR_DELIVERY'];

// Soonest booking first, so what is due next is at the top and is never pushed
// off a limited list by newer orders booked for later.
const BY_BOOKING: Prisma.OrderOrderByWithRelationInput[] = [
  { scheduledDate: { sort: 'asc', nulls: 'last' } },
  { scheduledTime: { sort: 'asc', nulls: 'last' } },
  { createdAt: 'asc' },
];

/**
 * GET /api/riders/jobs - Dashboard payload for the rider portal: profile and
 * availability, their in-flight jobs, available (unassigned) jobs, and an
 * earnings summary — one fetch for the whole dashboard.
 */
export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['RIDER']);
  if (!auth.ok) return auth.response;

  try {
    const userId = auth.session.userId;

    // Get rider
    const rider = await prisma.rider.findUnique({
      where: { userId },
      include: {
        user: {
          select: { fullName: true },
        },
      },
    });

    if (!rider) {
      return NextResponse.json({ error: 'Rider not found' }, { status: 404 });
    }

    // Authentication is not authorisation. An unapproved rider must not see
    // customer names, phone numbers or addresses: until this gate existed, a
    // brand-new rider who had never been checked could read live customer
    // data simply by logging in.
    //
    // The dashboard still loads for them — they get their own profile back
    // with no jobs — so the UI can show "awaiting approval" instead of an
    // error page that looks like a bug.
    if (rider.approvalStatus !== 'APPROVED') {
      return NextResponse.json(
        {
          rider: {
            id: rider.id,
            fullName: rider.user.fullName,
            availabilityStatus: rider.availabilityStatus,
            approvalStatus: rider.approvalStatus,
            verificationStatus: rider.verificationStatus,
            verificationReason: rider.verificationReason,
            walletBalance: rider.walletBalance,
          },
          // Same field names as the unrestricted payload. The dashboard reads
          // jobs/assignedJobs; renaming them here made an unapproved rider's
          // screen claim "0 jobs available" instead of showing the gate.
          jobs: [],
          assignedJobs: [],
          earnings: { today: 0, week: 0, allTime: 0 },
          restricted: true,
          message:
            rider.approvalStatus === 'PENDING'
              ? 'Your account is awaiting approval. Jobs will appear here once you are approved.'
              : 'Your account cannot take jobs in its current state. Please contact support.',
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // Fetch available orders (not yet assigned to a rider, payment completed)
    const availableJobs = await prisma.order.findMany({
      where: {
        status: 'PAID_UNASSIGNED',
        paymentStatus: 'PAID',
        riderId: null, // No rider assigned yet
        serviceType: 'LAUNDRY', // Rider dispatch applies to laundry orders only
        // Drop-off customers bring and collect their own items, so there is no
        // trip for a rider. NULL (older orders) means home pickup and stays in.
        OR: [{ pickupOption: null }, { pickupOption: { not: 'PARTNER_DROPOFF' } }],
      },
      // No customer details: every approved rider sees this list, and only the
      // one who takes the job needs them.
      include: { items: true },
      orderBy: BY_BOOKING,
      take: 20,
    });

    // The rider's own in-flight jobs.
    const assignedOrders = await prisma.order.findMany({
      where: {
        riderId: rider.id,
        status: { in: RIDER_ACTIVE_STATUSES },
      },
      include: {
        customer: {
          include: {
            user: {
              select: {
                fullName: true,
                phone: true,
              },
            },
          },
        },
        items: true,
        commissions: {
          where: { riderId: rider.id },
          select: { amount: true },
        },
      },
      orderBy: BY_BOOKING,
    });

    const [today, weekStart] = [
      new Date(new Date().setHours(0, 0, 0, 0)),
      new Date(new Date().setHours(0, 0, 0, 0)),
    ];
    weekStart.setDate(weekStart.getDate() - 7);

    const earnings = await prisma.commission.aggregate({
      where: {
        riderId: rider.id,
        createdAt: { gte: weekStart },
      },
      _sum: { amount: true },
    });
    const earningsToday = await prisma.commission.aggregate({
      where: {
        riderId: rider.id,
        createdAt: { gte: today },
      },
      _sum: { amount: true },
    });

    const toJobDTO = (
      order: (typeof availableJobs)[number] & {
        commissions?: Array<{ amount: number }>;
      },
      { accepted }: { accepted: boolean }
    ) => ({
      id: order.id,
      orderNumber: formatOrderNumber(order.id),
      serviceType: order.serviceType,
      status: order.status,
      taskFee: order.commissions?.[0]?.amount ?? RIDER_TASK_FEE_NAIRA,
      pickupAddress: accepted ? order.pickupAddress : addressArea(order.pickupAddress),
      deliveryAddress: accepted ? order.deliveryAddress : addressArea(order.deliveryAddress),
      pickupOption: order.pickupOption,
      scheduledDate: order.scheduledDate,
      scheduledTime: order.scheduledTime,
      itemCount: order.items?.length || 0,
      createdAt: order.createdAt,
    });

    return NextResponse.json(
      {
        rider: {
          fullName: rider.user.fullName,
          approvalStatus: rider.approvalStatus,
          availabilityStatus: rider.availabilityStatus,
          verificationStatus: rider.verificationStatus,
          verificationReason: rider.verificationReason,
          walletBalance: rider.walletBalance,
        },
        earnings: {
          today: earningsToday._sum.amount ?? 0,
          thisWeek: earnings._sum.amount ?? 0,
          allTime: rider.walletBalance,
        },
        assignedJobs: assignedOrders.map((order) => ({
          ...toJobDTO(order, { accepted: !!order.riderAcceptedAt }),
          // Offered to this rider but not yet accepted: the order will not
          // move until they answer, and the job is passed on if they do not.
          awaitingAcceptance: !order.riderAcceptedAt,
          responseDueAt: order.riderAcceptedAt ? null : order.riderResponseDueAt,
          customer: order.riderAcceptedAt
            ? {
                name: order.customer?.user.fullName || 'Unknown',
                phone: order.customer?.user.phone || '',
              }
            : null,
        })),
        jobs: availableJobs.map((order) => toJobDTO(order, { accepted: false })),
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('Get rider jobs error:', error);
    return NextResponse.json({ error: 'Failed to fetch jobs' }, { status: 500 });
  }
}
