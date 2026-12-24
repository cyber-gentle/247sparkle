import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { expirePartnerResponses } from '@/lib/partner-response-expiry';
import { expireRiderOffers, sweepReturnDeliveries } from '@/lib/rider-routing';
import { sweepOrdersWithoutShop } from '@/lib/dropoff';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Re-route orders whose partner response window lapsed.
 *
 * Called by a scheduler with the shared secret in `x-cron-secret`, or by an
 * authenticated admin using their session cookie. Cheap and idempotent, so it
 * is safe to run every few minutes; `run` is only recorded for visibility.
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
    const ranAt = new Date();
    const result = await expirePartnerResponses(ranAt);
    // Same ten-minute tick: give any ready order still without a rider another
    // try, so a rider coming on duty picks up what was waiting.
    // A rider who was offered a job and let the window pass loses it to the
    // next rider; do that first so the return sweep sees the freed orders.
    const riderOffers = await expireRiderOffers(ranAt);
    // An order waiting for a shop (none was free, or all of them missed it) is
    // offered again here.
    const waitingForShop = await sweepOrdersWithoutShop(ranAt);
    const returnDeliveries = await sweepReturnDeliveries();
    return NextResponse.json({
      ranAt: ranAt.toISOString(),
      ...result,
      riderOffers,
      waitingForShop,
      returnDeliveries,
    });
  } catch (error) {
    console.error('Partner response sweep failed:', error);
    return NextResponse.json({ error: 'Sweep failed' }, { status: 500 });
  }
}
