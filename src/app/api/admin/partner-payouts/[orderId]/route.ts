import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { initiatePartnerPayout, PayoutError, reconcilePartnerPayout } from '@/lib/partner-payouts';

/**
 * POST /api/admin/partner-payouts/[orderId] - pay a partner for one delivered
 * order by Paystack transfer.
 *
 * Safe to retry: an existing transfer reference is verified instead of sending
 * a second transfer, and a paid record is returned untouched.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const limited = await rateLimitRequest(request, 'partner-payout', RATE_LIMIT_POLICIES.mutation);
  if (limited) return limited;

  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const { orderId } = await params;
    const result = await initiatePartnerPayout(orderId, auth.session.userId);
    return NextResponse.json(
      {
        state: result.state,
        payout: {
          orderId: result.record.orderId,
          status: result.record.status,
          amountKobo: result.record.amountKobo,
          reference: result.record.payoutReference,
          paidAt: result.record.paidAt,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (error instanceof PayoutError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Partner payout error:', error);
    return NextResponse.json({ error: 'Failed to pay partner' }, { status: 500 });
  }
}

/**
 * GET /api/admin/partner-payouts/[orderId] - reconcile against Paystack.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const { orderId } = await params;
    const record = await reconcilePartnerPayout(orderId);
    return NextResponse.json(
      {
        payout: {
          orderId: record.orderId,
          status: record.status,
          amountKobo: record.amountKobo,
          failureReason: record.payoutFailureReason,
          paidAt: record.paidAt,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (error instanceof PayoutError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Partner payout reconcile error:', error);
    return NextResponse.json({ error: 'Failed to reconcile payout' }, { status: 500 });
  }
}
