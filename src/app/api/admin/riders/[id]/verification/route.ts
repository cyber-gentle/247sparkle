import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireRole } from '@/lib/api-auth';
import { resetRiderAttempts, resolveRiderReview } from '@/lib/rider-verification';

export const dynamic = 'force-dynamic';

const decisionSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  note: z.string().trim().max(500).optional(),
});

/**
 * POST /api/admin/riders/[id]/verification — decide a borderline case.
 *
 * Only meaningful for PENDING_REVIEW, but allowed at any time so an admin can
 * override a FAILED verdict they believe is a camera problem rather than a
 * fraudulent one. Every decision is audited.
 *
 * PATCH clears the daily attempt counter for a rider who has used both tries
 * and needs another one. It does not change their verdict.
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

const resetSchema = z.object({ note: z.string().trim().max(500).optional() });

/** PATCH /api/admin/riders/[id]/verification — grant fresh attempts today. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  const body = await request.json().catch(() => null);
  const parsed = resetSchema.safeParse(body ?? {});
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid body' }, { status: 400 });
  }

  const { id } = await params;
  const result = await resetRiderAttempts(id, auth.session.userId, parsed.data.note);
  return NextResponse.json({ ok: true, ...result });
}
