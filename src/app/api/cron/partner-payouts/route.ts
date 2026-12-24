import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import { businessDay, reconcileOpenBatches, runEndOfDayPayouts } from '@/lib/partner-payouts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * End-of-day partner payouts.
 *
 * Called by a Render cron job (or any scheduler) with the shared secret in
 * `x-cron-secret`, or by an authenticated admin using their session cookie.
 *
 * Settles the last finished UTC day, not today, so it can be called at any hour
 * and any number of times: the first call after midnight UTC (01:00 in Lagos)
 * pays, later ones find nothing left to do. The scheduler's timing is therefore
 * irrelevant as long as it calls at least once a day, and a missed day is
 * picked up by the next call.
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

const DAY_MS = 24 * 60 * 60 * 1000;

const runSchema = z.object({
  // Optional: settle a specific UTC day instead of yesterday. Matches the admin
  // endpoint so a bad run can be re-settled without moving the clock.
  day: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

export async function POST(request: NextRequest) {
  const isCron = authorizedCron(request);
  const role = request.headers.get('x-user-role');

  if (!isCron && role !== 'ADMIN') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const { day } = runSchema.parse(body ?? {});
    // Noon UTC keeps the requested date clear of any boundary rounding.
    const runDate = day
      ? new Date(`${day}T12:00:00Z`)
      : new Date(businessDay(new Date()).getTime() - DAY_MS);

    // Settle anything still in flight before starting a new run.
    const reconciliation = await reconcileOpenBatches(null);
    const { batchDate, result } = await runEndOfDayPayouts(runDate, null, {
      retryOncePerDay: true,
    });

    return NextResponse.json(
      {
        batchDate: batchDate.toISOString().slice(0, 10),
        ...result,
        reconciled: reconciliation,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: 'Invalid day — expected YYYY-MM-DD' }, { status: 400 });
    }
    console.error('End-of-day payout run error:', error);
    return NextResponse.json({ error: 'Payout run failed' }, { status: 500 });
  }
}
