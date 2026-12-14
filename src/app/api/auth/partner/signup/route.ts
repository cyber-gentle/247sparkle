import { NextRequest, NextResponse } from 'next/server';
import { hash } from 'bcryptjs';
import prisma from '@/lib/db';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { partnerSignupRequestSchema } from '@/lib/provider-signup-validation';
import { verifyCompany } from '@/lib/dojah';
import {
  checkSignupLiveness,
  isProviderFault,
  noteSignupAttempt,
  storeSignupSelfie,
} from '@/lib/signup-liveness';
import { normalizePhone, tryFingerprintNin } from '@/lib/identity';
import {
  DUPLICATE_ACCOUNT_MESSAGE,
  findExistingAccount,
  isUniqueViolation,
} from '@/lib/signup-identity';

export async function POST(request: NextRequest) {
  const limited = await rateLimitRequest(request, 'auth', RATE_LIMIT_POLICIES.auth);
  if (limited) return limited;

  try {
    const body = await request.json();
    const parsed = partnerSignupRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || 'Validation failed',
          details: parsed.error.issues,
        },
        { status: 400 }
      );
    }
    const validatedData = parsed.data;

    // One person, one account: a matching email, phone number or NIN means an
    // account already exists, whatever role it was opened for.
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

    // Both registry checks run before a single row is written. The owner is
    // proven real by a live selfie matched against their NIN, and the business
    // is proven registered by its CAC number. Neither proves the owner *owns*
    // that business — the basic CAC endpoint returns no directors — so an admin
    // still makes that call at approval.
    const attempt = noteSignupAttempt(validatedData.email);
    if (!attempt.allowed) {
      return NextResponse.json(
        {
          error: `Too many verification attempts. Try again in ${attempt.retryAfterHours} hours.`,
        },
        { status: 429 }
      );
    }

    const [liveness, company] = await Promise.all([
      checkSignupLiveness({
        nin: validatedData.nin,
        selfieBase64: validatedData.selfie,
        claimedName: validatedData.ownerName,
      }),
      verifyCompany({
        rcNumber: validatedData.cacNumber,
        claimedName: validatedData.businessName,
      }),
    ]);

    // A face that matches but a name the registry spells differently is a
    // human's decision, not a rejection. Anything else is a real failure, and
    // the reason is stored so an admin can see what to correct.
    const livenessStatus =
      liveness.result === 'VERIFIED'
        ? 'VERIFIED'
        : liveness.result === 'PENDING_REVIEW'
          ? 'PENDING_REVIEW'
          : 'FAILED';
    const livenessReason =
      liveness.result === 'VERIFIED'
        ? null
        : (liveness.reason ??
          (liveness.result === 'PENDING_REVIEW'
            ? 'Reviewing the name on record'
            : 'did not match'));

    // A provider outage is ours, not the partner's — retrying costs them
    // nothing, so it must not be recorded as a failed attempt against them.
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

    const selfieUrl = await storeSignupSelfie(validatedData.selfie, 'partners');

    const user = await prisma.user.create({
      data: {
        fullName: validatedData.businessName,
        email: validatedData.email,
        phone: validatedData.phone,
        phoneKey,
        ninFingerprint,
        passwordHash,
        role: 'PARTNER',
        partner: {
          create: {
            businessName: validatedData.businessName,
            ownerName: validatedData.ownerName,
            ownerPhotoUrl: selfieUrl,
            selfieUrl,
            faceMatchScore: liveness.score ?? null,
            livenessStatus,
            livenessReason,
            cacNumber: validatedData.cacNumber.trim(),
            cacCompanyName: company.companyName ?? null,
            cacVerifiedAt: company.verified ? new Date() : null,
            ninVerifiedAt: livenessStatus === 'VERIFIED' ? new Date() : null,
            verificationStatus:
              company.verified && livenessStatus === 'VERIFIED'
                ? 'VERIFIED'
                : livenessStatus === 'VERIFIED'
                  ? 'FAILED'
                  : livenessStatus,
            verificationReason:
              company.verified || !company.reason ? livenessReason : `CAC: ${company.reason}`,
            address: validatedData.address,
            openingTime: validatedData.openingTime,
            closingTime: validatedData.closingTime,
            daysOfOpening: validatedData.daysOfOpening
              ? JSON.stringify(validatedData.daysOfOpening)
              : null,
            approvalStatus: 'PENDING',
          },
        },
      },
      include: {
        partner: true,
      },
    });

    return NextResponse.json(
      {
        message: 'Partner signup submitted. Pending admin approval.',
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
    // indexes are what actually settles it. Same answer either way.
    if (isUniqueViolation(error)) {
      return NextResponse.json({ error: DUPLICATE_ACCOUNT_MESSAGE }, { status: 409 });
    }

    console.error('Partner signup error:', error);
    return NextResponse.json({ error: 'Partner signup failed' }, { status: 500 });
  }
}
