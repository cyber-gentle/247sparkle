import prisma from '@/lib/db';
import { logger } from '@/lib/logger';
import { isDojahConfigured, verifyCompany } from '@/lib/dojah';

export type VerifyPartnerResult = {
  status: 'VERIFIED' | 'PENDING_REVIEW' | 'FAILED';
  reason?: string;
  companyName?: string;
};

/**
 * Re-check a partner's business and record the outcome, which the approval gate
 * reads.
 *
 * A partner is a business and its owner, so both must have passed. The owner's
 * check needs their live face and happens only at signup; this can repeat the
 * CAC lookup, but it must never turn an owner who failed into a verified one.
 *
 * Never throws: a provider outage records FAILED with the reason, because an
 * admin needs to see why rather than a blank error page.
 */
export async function verifyPartner(partnerId: string): Promise<VerifyPartnerResult> {
  const partner = await prisma.partner.findUnique({
    where: { id: partnerId },
    select: {
      id: true,
      businessName: true,
      ownerName: true,
      cacNumber: true,
      livenessStatus: true,
      livenessReason: true,
    },
  });

  if (!partner) return { status: 'FAILED', reason: 'PARTNER_NOT_FOUND' };

  if (!isDojahConfigured()) {
    return record(partnerId, {
      status: 'FAILED',
      reason: 'DOJAH_NOT_CONFIGURED — add DOJAH_APP_ID and DOJAH_SECRET_KEY',
    });
  }

  if (!partner.cacNumber) {
    return record(partnerId, {
      status: 'FAILED',
      reason: 'No CAC number on file. The partner must supply their RC/BN number.',
    });
  }

  // 1. The business.
  const company = await verifyCompany({
    rcNumber: partner.cacNumber,
    claimedName: partner.businessName,
  });
  if (!company.verified) {
    return record(partnerId, {
      status: 'FAILED',
      reason: `CAC: ${company.reason ?? 'not verified'}`,
      companyName: company.companyName,
    });
  }

  logger.info('dojah_partner_business_verified', { partnerId });

  // 2. The owner, from signup.
  if (partner.livenessStatus !== 'VERIFIED') {
    return record(
      partnerId,
      {
        status: partner.livenessStatus === 'PENDING_REVIEW' ? 'PENDING_REVIEW' : 'FAILED',
        reason: `The business is registered, but the owner has not passed the live identity check${
          partner.livenessReason ? ` (${partner.livenessReason})` : ''
        }`,
        companyName: company.companyName,
      },
      { businessVerified: true }
    );
  }

  return record(
    partnerId,
    { status: 'VERIFIED', companyName: company.companyName },
    { businessVerified: true }
  );
}

async function record(
  partnerId: string,
  result: VerifyPartnerResult,
  { businessVerified = false }: { businessVerified?: boolean } = {}
) {
  try {
    await prisma.partner.update({
      where: { id: partnerId },
      data: {
        verificationStatus: result.status,
        verificationReason: result.reason ?? null,
        cacCompanyName: result.companyName ?? undefined,
        cacVerifiedAt: businessVerified ? new Date() : null,
      },
    });
  } catch (error) {
    logger.error('partner_verification_write_failed', { partnerId, error });
  }
  return result;
}
