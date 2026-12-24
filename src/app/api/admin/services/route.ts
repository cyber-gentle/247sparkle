import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/api-auth';
import { serviceStatuses } from '@/lib/service-status';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/services - are the outside services set up?
 *
 * ?quick=1 only looks at our own settings, for the banner on every admin page.
 */
export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  const services = await serviceStatuses({ ask: !request.nextUrl.searchParams.has('quick') });
  return NextResponse.json({ services }, { headers: { 'Cache-Control': 'no-store' } });
}
