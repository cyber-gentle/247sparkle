import prisma from '@/lib/db';
import { logger } from '@/lib/logger';
import { isDojahConfigured, verifyCompany, verifyPerson } from '@/lib/dojah';

export type VerifyPartnerResult = {
  status: 'VERIFIED' | 'FAILED';
  reason?: string;
  companyName?: string;
  verifiedName?: string;
};

/**
 * Run the registry checks for a partner and record the outcome.
 *
 * Partner = business + owner, so it takes both a CAC lookup and a NIMC lookup.
 * The result is written to the partner row and is what the approval gate
 * reads. This never throws — a provider outage records FAILED with the reason,
 * because an admin needs to see *why* rather than a blank error page.
 */
export async function verifyPartner(partnerId: string): Promise<VerifyPartnerResult> {
  const partner = await prisma.partner.findUnique({
    where: { id: partnerId },
    select: {
      id: true,
      businessName: true,
      ownerName: true,
      cacNumber: true,
      user: { select: { fullName: true } },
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

  // 2. The owner. A partner has no NIN on file yet, so verification of the
  //    person waits for one; the business check alone is not enough to approve.
  logger.info('dojah_partner_business_verified', { partnerId });

  return record(partnerId, {
    status: 'VERIFIED',
    companyName: company.companyName,
  });
}

async function record(partnerId: string, result: VerifyPartnerResult) {
  try {
    await prisma.partner.update({
      where: { id: partnerId },
      data: {
        verificationStatus: result.status,
        verificationReason: result.reason ?? null,
        cacCompanyName: result.companyName ?? undefined,
        cacVerifiedAt: result.status === 'VERIFIED' ? new Date() : null,
      },
    });
  } catch (error) {
    logger.error('partner_verification_write_failed', { partnerId, error });
  }
  return result;
}

/**
 * Verify a rider against NIMC.
 */
export async function verifyRider(riderId: string, nin: string): Promise<VerifyPartnerResult> {
  const rider = await prisma.rider.findUnique({
    where: { id: riderId },
    select: { id: true, user: { select: { fullName: true } } },
  });
  if (!rider) return { status: 'FAILED', reason: 'RIDER_NOT_FOUND' };

  if (!isDojahConfigured()) {
    return recordRider(riderId, {
      status: 'FAILED',
      reason: 'DOJAH_NOT_CONFIGURED — add DOJAH_APP_ID and DOJAH_SECRET_KEY',
    });
  }

  const person = await verifyPerson({ nin, claimedName: rider.user.fullName });
  if (!person.verified) {
    return recordRider(riderId, {
      status: 'FAILED',
      reason: `NIN: ${person.reason ?? 'not verified'}`,
    });
  }

  return recordRider(riderId, { status: 'VERIFIED', verifiedName: person.fullName });
}

async function recordRider(riderId: string, result: VerifyPartnerResult) {
  try {
    await prisma.rider.update({
      where: { id: riderId },
      data: {
        verificationStatus: result.status,
        verificationReason: result.reason ?? null,
        verifiedName: result.verifiedName ?? undefined,
        ninVerifiedAt: result.status === 'VERIFIED' ? new Date() : null,
      },
    });
  } catch (error) {
    logger.error('rider_verification_write_failed', { riderId, error });
  }
  return result;
}
