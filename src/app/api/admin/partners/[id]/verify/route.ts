import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/api-auth';
import { verifyPartner } from '@/lib/partner-verification';

export const dynamic = 'force-dynamic';

/**
 * POST /api/admin/partners/[id]/verify — run the registry checks for a partner.
 *
 * Separate from approval on purpose: verification can be re-run (a registry
 * outage, a corrected CAC number) without touching approval state, and
 * approval reads whatever the last verification recorded.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  const { id } = await params;

  const result = await verifyPartner(id);

  return NextResponse.json(result, {
    // 200 either way: the request succeeded, the *verification* may not have.
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}
