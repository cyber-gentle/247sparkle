import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/api-auth';
import { resolveRiderReview } from '@/lib/rider-verification';

export const dynamic = 'force-dynamic';

const decisionSchema = z.object({ decision: z.enum(['APPROVE', 'REJECT']) });

/**
 * POST /api/admin/riders/[id]/verification — decide a borderline case.
 *
 * Only meaningful for PENDING_REVIEW, but allowed at any time so an admin can
 * override a FAILED verdict they believe is a camera problem rather than a
 * fraudulent one. Every decision is audited.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = decisionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'decision must be APPROVE or REJECT' }, { status: 400 });
  }

  const { id } = await params;
  const result = await resolveRiderReview(id, parsed.data.decision, auth.session.userId);
  return NextResponse.json(result);
}
