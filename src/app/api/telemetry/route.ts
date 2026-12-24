import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { getSessionFromRequest } from '@/lib/auth';
import { CHECKOUT_STEPS, pathPattern, recordCheckoutStep, recordError } from '@/lib/telemetry';

const eventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('checkout'), step: z.enum(CHECKOUT_STEPS) }),
  z.object({ type: z.literal('error'), path: z.string().startsWith('/').max(500) }),
]);

/**
 * POST /api/telemetry - count a booking step, or a page that crashed.
 *
 * Public, because sign-in pages can crash too, but a booking step only counts
 * from a signed-in customer. Who they are is never stored.
 */
export async function POST(request: NextRequest) {
  const limited = await rateLimitRequest(request, 'telemetry', RATE_LIMIT_POLICIES.mutation);
  if (limited) return limited;

  const parsed = eventSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid event' }, { status: 400 });

  const event = parsed.data;
  if (event.type === 'error') {
    await recordError('PAGE_ERROR', pathPattern(event.path));
  } else {
    const session = await getSessionFromRequest(request);
    if (session?.role !== 'CUSTOMER') {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    // Counting must never get in the way of a booking.
    await recordCheckoutStep(event.step).catch(() => undefined);
  }
  return new NextResponse(null, { status: 204 });
}
