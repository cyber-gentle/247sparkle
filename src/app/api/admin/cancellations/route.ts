import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { OPEN_REQUEST_STATUSES } from '@/lib/cancellations';

export const dynamic = 'force-dynamic';

/** GET /api/admin/cancellations - requests awaiting a decision, plus recent history. */
export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const include = {
      order: { select: { id: true, status: true, paymentStatus: true, totalAmount: true } },
      customer: { select: { user: { select: { fullName: true, phone: true } } } },
    };
    // Open requests are listed in full, oldest first: money is on hold for them.
    const [open, closed] = await Promise.all([
      prisma.cancellationRequest.findMany({
        where: { status: { in: [...OPEN_REQUEST_STATUSES] } },
        orderBy: { createdAt: 'asc' },
        include,
      }),
      prisma.cancellationRequest.findMany({
        where: { status: { notIn: [...OPEN_REQUEST_STATUSES] } },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include,
      }),
    ]);
    const requests = [...open, ...closed];

    return NextResponse.json(
      {
        requests: requests.map((r) => ({
          id: r.id,
          type: r.type,
          reason: r.reason,
          status: r.status,
          createdAt: r.createdAt,
          adminNote: r.adminNote,
          refundAmount: r.refundAmount,
          refundReference: r.refundReference,
          order: r.order,
          customer: {
            name: r.customer.user.fullName,
            phone: r.customer.user.phone,
          },
        })),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('Admin cancellations error:', error);
    return NextResponse.json({ error: 'Failed to load requests' }, { status: 500 });
  }
}
