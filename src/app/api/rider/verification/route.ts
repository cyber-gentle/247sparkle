import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { verifyRiderIdentity } from '@/lib/rider-verification';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const submitSchema = z.object({
  nin: z
    .string()
    .trim()
    .regex(/^\d{11}$/, 'Enter your 11-digit NIN'),
  // Base64 image, with or without a data: prefix. ~8MB of base64 is generous
  // for a phone selfie and bounded so a huge body cannot exhaust memory.
  selfie: z
    .string({ message: 'Take a live selfie to continue' })
    .trim()
    .min(100, 'A selfie is required')
    .max(8_000_000),
});

/**
 * GET /api/rider/verification — what the rider needs to know to act.
 */
export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['RIDER']);
  if (!auth.ok) return auth.response;

  const rider = await prisma.rider.findUnique({
    where: { userId: auth.session.userId },
    select: {
      verificationStatus: true,
      verificationReason: true,
      faceMatchScore: true,
      lastVerificationAt: true,
      verificationAttempts: true,
    },
  });
  if (!rider) return NextResponse.json({ error: 'Rider not found' }, { status: 404 });

  return NextResponse.json(rider, { headers: { 'Cache-Control': 'no-store' } });
}

/**
 * POST /api/rider/verification — submit NIN + selfie for NIMC verification.
 */
export async function POST(request: NextRequest) {
  const limited = await rateLimitRequest(
    request,
    'rider-verification',
    RATE_LIMIT_POLICIES.mutation
  );
  if (limited) return limited;

  const auth = await requireRole(request, ['RIDER']);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json().catch(() => null);
    if (!body) return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });

    const parsed = submitSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid submission' },
        { status: 400 }
      );
    }

    const result = await verifyRiderIdentity(auth.session.userId, {
      nin: parsed.data.nin,
      selfieBase64: parsed.data.selfie,
    });

    if (result.status === 'FAILED' && result.reason === 'TOO_MANY_ATTEMPTS') {
      return NextResponse.json(
        {
          error:
            'Too many verification attempts today. Please try again tomorrow, or contact support.',
          code: 'TOO_MANY_ATTEMPTS',
          retryAfterHours: result.retryAfterHours,
        },
        { status: 429 }
      );
    }

    // 200 in every other case: the request succeeded, the verdict is the body.
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Rider verification error:', error);
    return NextResponse.json({ error: 'Verification failed to run' }, { status: 500 });
  }
}
