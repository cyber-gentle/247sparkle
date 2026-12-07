import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/api-auth';

/** Partner earnings and payouts are not yet recorded in a reliable ledger. */
export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['PARTNER']);
  if (!auth.ok) return auth.response;
  return NextResponse.json({ available: false }, { headers: { 'Cache-Control': 'no-store' } });
}
