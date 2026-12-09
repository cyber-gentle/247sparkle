import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { parseQuotationStatus, QUOTATION_STATUSES } from '@/lib/quotation-status';

/**
 * PUT /api/quotations/[id] — admin responds to / converts a quotation.
 *
 * The status is normalised to upper case, so a client sending `responded`
 * works exactly like `RESPONDED`. The stored value always matches what
 * creation writes and what /api/admin/stats counts.
 */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }

    const status = parseQuotationStatus((body as { status?: unknown }).status);
    if (!status) {
      return NextResponse.json(
        { error: `status must be one of: ${QUOTATION_STATUSES.join(', ')}` },
        { status: 400 }
      );
    }

    const { id } = await params;

    const quotation = await prisma.quotation.update({
      where: { id },
      data: {
        status,
        // NEW means nothing has been answered yet; any other status stamps it.
        respondedAt: status === 'NEW' ? null : new Date(),
      },
    });

    return NextResponse.json({ quotation });
  } catch (error: any) {
    // Prisma throws P2025 when the record is not found
    if (error?.code === 'P2025') {
      return NextResponse.json({ error: 'Quotation not found' }, { status: 404 });
    }
    console.error('Update quotation error:', error);
    return NextResponse.json({ error: 'Failed to update quotation' }, { status: 500 });
  }
}
