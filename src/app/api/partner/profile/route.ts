import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';

import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';

const updateProfileSchema = z
  .object({
    openingTime: z.string().optional(),
    closingTime: z.string().optional(),
    daysOfOpening: z.array(z.string()).optional(),
    bankName: z.string().optional(),
    bankCode: z.string().optional(),
    accountNumber: z.string().optional(),
    accountName: z.string().optional(),
    workloadStatus: z.enum(['AVAILABLE', 'BUSY']).optional(),
  })
  .strict();

export async function GET(request: NextRequest) {
  try {
    const auth = await requireRole(request, ['PARTNER']);
    if (!auth.ok) return auth.response;
    const userId = auth.session.userId;

    const partner = await prisma.partner.findUnique({
      where: { userId },
      include: {
        user: { select: { fullName: true, email: true, phone: true, twoFactorEnabled: true } },
      },
    });

    if (!partner) return NextResponse.json({ error: 'Partner not found' }, { status: 404 });

    return NextResponse.json({
      partner: {
        id: partner.id,
        businessName: partner.businessName,
        ownerName: partner.ownerName,
        email: partner.user.email,
        phone: partner.user.phone,
        address: partner.address,
        ownerPhotoUrl: partner.ownerPhotoUrl,
        openingTime: partner.openingTime,
        closingTime: partner.closingTime,
        daysOfOpening: partner.daysOfOpening ? JSON.parse(partner.daysOfOpening) : [],
        bankName: partner.bankName,
        bankCode: partner.bankCode,
        accountNumber: partner.accountNumber,
        accountName: partner.accountName,
        approvalStatus: partner.approvalStatus,
        workloadStatus: partner.workloadStatus,
        twoFactorEnabled: partner.user.twoFactorEnabled ?? false,
      },
    });
  } catch (error) {
    console.error('Get partner profile error:', error);
    return NextResponse.json({ error: 'Failed to fetch profile' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const limited = await rateLimitRequest(request, 'partner-mutation', RATE_LIMIT_POLICIES.mutation);
  if (limited) return limited;
  const auth = await requireRole(request, ['PARTNER']);
  if (!auth.ok) return auth.response;
  try {
    const body = await request.json();
    if (
      body &&
      typeof body === 'object' &&
      ['businessName', 'ownerName', 'phone', 'address'].some((key) =>
        Object.prototype.hasOwnProperty.call(body, key)
      )
    ) {
      return NextResponse.json(
        { error: 'Business identity details cannot be edited. Contact support for corrections.' },
        { status: 403 }
      );
    }
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success)
      return NextResponse.json({ error: 'Invalid profile update' }, { status: 400 });
    const data = parsed.data;
    const partner = await prisma.partner.findUnique({
      where: { userId: auth.session.userId },
      select: { id: true, approvalStatus: true },
    });
    if (!partner) return NextResponse.json({ error: 'Partner not found' }, { status: 404 });
    if (partner.approvalStatus !== 'APPROVED')
      return NextResponse.json(
        { error: 'Profile updates are available after approval' },
        { status: 403 }
      );
    const result = await prisma.partner.updateMany({
      where: { id: partner.id, approvalStatus: 'APPROVED' },
      data: {
        openingTime: data.openingTime,
        closingTime: data.closingTime,
        daysOfOpening:
          data.daysOfOpening !== undefined ? JSON.stringify(data.daysOfOpening) : undefined,
        bankName: data.bankName,
        bankCode: data.bankCode,
        accountNumber: data.accountNumber,
        accountName: data.accountName,
        workloadStatus: data.workloadStatus,
      },
    });
    if (result.count !== 1)
      return NextResponse.json({ error: 'Profile update unavailable' }, { status: 409 });
    return NextResponse.json({ message: 'Profile updated successfully' });
  } catch (error) {
    console.error('Update partner profile error:', error);
    return NextResponse.json({ error: 'Failed to update profile' }, { status: 500 });
  }
}
