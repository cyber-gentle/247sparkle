import { NextRequest, NextResponse } from 'next/server';
import { hash } from 'bcryptjs';
import { ZodError } from 'zod';
import prisma from '@/lib/db';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { riderSignupSchema } from '@/lib/provider-signup-validation';
import { normalizePhone, tryFingerprintNin } from '@/lib/identity';
import {
  DUPLICATE_ACCOUNT_MESSAGE,
  findExistingAccount,
  isUniqueViolation,
} from '@/lib/signup-identity';
import {
  checkSignupLiveness,
  isProviderFault,
  noteSignupAttempt,
  storeSignupSelfie,
} from '@/lib/signup-liveness';

export async function POST(request: NextRequest) {
  const limited = await rateLimitRequest(request, 'auth', RATE_LIMIT_POLICIES.auth);
  if (limited) return limited;

  try {
    const body = await request.json();
    const validatedData = riderSignupSchema.parse(body);

    // One person, one account. A matching email, phone or NIN is refused
    // whatever role the existing account has, and the refusal says nothing
    // about which account it is.
    const phoneKey = normalizePhone(validatedData.phone);
    const ninFingerprint = tryFingerprintNin(validatedData.nin);

    const alreadyRegistered = await findExistingAccount({
      email: validatedData.email,
      phoneKey,
      ninFingerprint,
    });

    if (alreadyRegistered) {
      return NextResponse.json({ error: DUPLICATE_ACCOUNT_MESSAGE }, { status: 409 });
    }

    // Liveness at signup, as the partner flow does: a live selfie matched
    // against the NIN the rider typed. It is also what makes the NIN
    // fingerprint above meaningful — the fingerprint records that this
    // person was checked, not just that a number was typed somewhere.
    const attempt = noteSignupAttempt(validatedData.email);
    if (!attempt.allowed) {
      return NextResponse.json(
        {
          error: `Too many verification attempts. Try again in ${attempt.retryAfterHours} hours.`,
        },
        { status: 429 }
      );
    }

    const liveness = await checkSignupLiveness({
      nin: validatedData.nin,
      selfieBase64: validatedData.selfie,
      claimedName: validatedData.fullName,
    });

    const livenessStatus = liveness.result;
    const livenessReason =
      liveness.result === 'VERIFIED'
        ? null
        : (liveness.reason ??
          (liveness.result === 'PENDING_REVIEW'
            ? 'Reviewing the name on record'
            : 'did not match'));

    // A provider outage is ours, not the applicant's — retrying costs them
    // nothing, and it must not be recorded as a failed attempt.
    if (isProviderFault(liveness.reason) && livenessStatus === 'FAILED') {
      return NextResponse.json(
        {
          error:
            'We could not reach the identity service just now. Your details are safe — try again in a moment.',
        },
        { status: 503 }
      );
    }

    // Hash password
    const passwordHash = await hash(validatedData.password, 12);

    const selfieUrl = await storeSignupSelfie(validatedData.selfie, 'riders');

    // Create user and rider
    const user = await prisma.user.create({
      data: {
        fullName: validatedData.fullName,
        email: validatedData.email,
        phone: validatedData.phone,
        phoneKey,
        ninFingerprint,
        passwordHash,
        role: 'RIDER',
        rider: {
          create: {
            address: validatedData.address,
            facePhotoUrl: selfieUrl,
            verificationStatus: livenessStatus,
            verificationReason: livenessReason,
            verifiedName: liveness.verifiedName ?? null,
            faceMatchScore: liveness.score ?? null,
            ninVerifiedAt: livenessStatus === 'VERIFIED' ? new Date() : null,
            approvalStatus: 'PENDING',
          },
        },
      },
      include: {
        rider: true,
      },
    });

    return NextResponse.json(
      {
        message: 'Rider signup submitted. Pending admin approval.',
        user: {
          id: user.id,
          fullName: user.fullName,
          email: user.email,
          role: user.role,
        },
      },
      { status: 201 }
    );
  } catch (error: any) {
    // Two signups can pass the check above at the same moment; the unique
    // indexes settle it. Same answer either way.
    if (isUniqueViolation(error)) {
      return NextResponse.json({ error: DUPLICATE_ACCOUNT_MESSAGE }, { status: 409 });
    }

    console.error('Rider signup error:', error);

    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: 'Validation failed', details: error.issues },
        { status: 400 }
      );
    }

    return NextResponse.json({ error: 'Rider signup failed' }, { status: 500 });
  }
}
