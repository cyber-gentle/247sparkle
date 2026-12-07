import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { reconcileOpenBatches, runEndOfDayPayouts } from '@/lib/partner-payouts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * End-of-day partner payouts.
 *
 * Called by a Render cron job (or any scheduler) with the shared secret in
 * `x-cron-secret`, or by an authenticated admin using their session cookie.
 * The run is idempotent per partner per day: re-running after the batch was
 * built pays only what is still outstanding, and a batch that already has a
 * Paystack reference is verified rather than sent again.
 */
function authorizedCron(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const provided = request.headers.get('x-cron-secret') ?? '';
  const a = Buffer.from(secret);
  const b = Buffer.from(provided);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  const isCron = authorizedCron(request);
  const role = request.headers.get('x-user-role');

  if (!isCron && role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    // Settle anything still in flight before starting a new run.
    const reconciliation = await reconcileOpenBatches();
    const { batchDate, result } = await runEndOfDayPayouts(new Date(), null);

    return NextResponse.json(
      {
        batchDate: batchDate.toISOString().slice(0, 10),
        ...result,
        reconciled: reconciliation,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('End-of-day payout run error:', error);
    return NextResponse.json({ error: 'Payout run failed' }, { status: 500 });
  }
}
