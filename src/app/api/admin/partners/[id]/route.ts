import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';

const approvalSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT', 'SUSPEND']),
  /**
   * Required to approve a partner whose registry verification has not passed.
   * Deliberately a separate, explicit field rather than a checkbox: approving
   * around identity verification should be a decision somebody typed out, and
   * it is recorded in the audit log with their user id against it.
   */
  overrideVerification: z.literal(true).optional(),
});

const ACTION_TO_STATUS: Record<string, string> = {
  APPROVE: 'APPROVED',
  REJECT: 'REJECTED',
  SUSPEND: 'SUSPENDED',
};

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const body = await request.json();
    const { action, overrideVerification } = approvalSchema.parse(body);

    // Hard gate: no approving an unverified partner without an explicit
    // override. A partner is paid real money and sent into customers' homes,
    // so "the admin looked at a photo" is not enough on its own.
    if (action === 'APPROVE' && !overrideVerification) {
      const existing = await prisma.partner.findUnique({
        where: { id },
        select: { verificationStatus: true, verificationReason: true },
      });

      if (!existing) {
        return NextResponse.json({ error: 'Partner not found' }, { status: 404 });
      }

      if (existing.verificationStatus !== 'VERIFIED') {
        return NextResponse.json(
          {
            error:
              'This partner has not passed identity verification. Verify them first, or approve with an explicit override.',
            code: 'VERIFICATION_REQUIRED',
            verificationStatus: existing.verificationStatus,
            verificationReason: existing.verificationReason,
          },
          { status: 409 }
        );
      }
    }

    const partner = await prisma.partner.update({
      where: { id },
      data: { approvalStatus: ACTION_TO_STATUS[action] },
      include: {
        user: { select: { fullName: true, email: true } },
      },
    });

    // An override is the interesting case — record who did it and why.
    if (action === 'APPROVE') {
      await prisma.auditLog.create({
        data: {
          action: overrideVerification
            ? 'PARTNER_APPROVED_VERIFICATION_OVERRIDE'
            : 'PARTNER_APPROVED',
          entityType: 'PARTNER',
          entityId: id,
          userId: auth.session.userId,
          changes: JSON.stringify({
            verificationStatus: partner.verificationStatus,
            override: Boolean(overrideVerification),
          }),
        },
      });
    }

    const { ninPhotoUrl: _omit, ...safePartner } = partner;
    return NextResponse.json(
      { message: `Partner ${action.toLowerCase()}d successfully`, partner: safePartner },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('Approve partner error:', error);

    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Validation failed', details: error.issues },
        { status: 400 }
      );
    }

    return NextResponse.json({ error: 'Failed to update partner' }, { status: 500 });
  }
}
