import { NextRequest, NextResponse } from 'next/server';
import { hash } from 'bcryptjs';
import { ZodError } from 'zod';
import prisma from '@/lib/db';
import { signToken } from '@/lib/auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { customerSignupSchema } from '@/lib/customer-signup-validation';
import { normalizePhone } from '@/lib/identity';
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

    // Validate input
    const validatedData = customerSignupSchema.parse(body);

    // One person, one account: a matching email or phone means an account
    // already exists, whatever role it was opened for.
    const phoneKey = normalizePhone(validatedData.phone);

    const alreadyRegistered = await findExistingAccount({
      email: validatedData.email,
      phoneKey,
    });

    if (alreadyRegistered) {
      return NextResponse.json({ error: DUPLICATE_ACCOUNT_MESSAGE }, { status: 409 });
    }

    // Hash password
    const passwordHash = await hash(validatedData.password, 12);

    // Create user and customer
    const user = await prisma.user.create({
      data: {
        fullName: validatedData.fullName,
        email: validatedData.email,
        phone: validatedData.phone,
        phoneKey,
        passwordHash,
        role: 'CUSTOMER',
        customer: {
          create: {},
        },
      },
      include: {
        customer: true,
      },
    });

    // Generate JWT token
    const token = await signToken({
      userId: user.id,
      email: user.email,
      role: 'CUSTOMER',
    });

    // Set auth cookie (server-side)
    const response = NextResponse.json(
      {
        message: 'Signup successful',
        user: {
          id: user.id,
          fullName: user.fullName,
          email: user.email,
          phone: user.phone,
        },
      },
      { status: 201 }
    );

    response.cookies.set('auth_token_customer', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 7 * 24 * 60 * 60,
    });

    return response;
  } catch (error: any) {
    // Two signups can pass the check above at the same moment; the unique
    // indexes settle it. Same answer either way.
    if (isUniqueViolation(error)) {
      return NextResponse.json({ error: DUPLICATE_ACCOUNT_MESSAGE }, { status: 409 });
    }

    console.error('Signup error:', error);

    if (error instanceof ZodError) {
      return NextResponse.json(
        { error: 'Validation failed', details: error.issues },
        { status: 400 }
      );
    }

    return NextResponse.json({ error: 'Signup failed' }, { status: 500 });
  }
}
