import { NextRequest, NextResponse } from 'next/server';
import { hash } from 'bcryptjs';
import prisma from '@/lib/db';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { partnerSignupRequestSchema } from '@/lib/provider-signup-validation';
import { identityPathFromReceipt } from '@/lib/private-identity';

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

    const identityPath = await identityPathFromReceipt(validatedData.ninPhotoUrl);
    if (!identityPath) {
      return NextResponse.json(
        { error: 'Identity upload has expired or is invalid. Please upload it again.' },
        { status: 400 }
      );
    }

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({
      where: { email: validatedData.email },
    });

    if (existingUser) {
      return NextResponse.json({ error: 'Email already registered' }, { status: 400 });
    }

    // Hash password
    const passwordHash = await hash(validatedData.password, 12);

    // Create user and partner. The ninPhotoUrl column is guaranteed by the
    // `20260917_partner_nin_photo` migration — never auto-ALTER the schema
    // from a request handler.
    const user = await prisma.user.create({
      data: {
        fullName: validatedData.businessName,
        email: validatedData.email,
        phone: validatedData.phone,
        passwordHash,
        role: 'PARTNER',
        partner: {
          create: {
            businessName: validatedData.businessName,
            ownerName: validatedData.ownerName,
            ownerPhotoUrl: validatedData.ownerPhotoUrl || null,
            ninPhotoUrl: identityPath,
            cacNumber: validatedData.cacNumber?.trim() || null,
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
    console.error('Partner signup error:', error);
    return NextResponse.json({ error: 'Partner signup failed' }, { status: 500 });
  }
}
