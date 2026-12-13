import prisma from '@/lib/db';
import { uploadImageBuffer } from '@/lib/cloudinary';
import { decodeImageBase64 } from '@/lib/image-bytes';
import { logger } from '@/lib/logger';
import { isDojahConfigured, verifyNinWithSelfie } from '@/lib/dojah';

/** Retries allowed per UTC day. Each attempt is a paid Dojah call. */
export const MAX_ATTEMPTS_PER_DAY = 2;

export type RiderVerifyResult = {
  status: 'VERIFIED' | 'PENDING_REVIEW' | 'FAILED';
  reason?: string;
  score?: number;
  fullName?: string;
  /** Present when the rider is rate-limited. */
  retryAfterHours?: number;
};

function startOfUtcDay(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/**
 * Verify a rider: NIN against NIMC, plus a selfie matched to the NIMC photo.
 *
 * Outcomes are deliberately three-way. A weak match is not a rejection — it
 * is a question for a human, because on a cheap phone camera the difference
 * between 68 and 78 is the lighting, not the person.
 *
 * Never throws: a provider fault becomes FAILED with the reason, which the
 * rider's dashboard can explain.
 */
export async function verifyRiderIdentity(
  userId: string,
  input: { nin: string; selfieBase64: string }
): Promise<RiderVerifyResult> {
  const rider = await prisma.rider.findUnique({
    where: { userId },
    select: {
      id: true,
      verificationAttempts: true,
      lastVerificationAt: true,
      user: { select: { fullName: true } },
    },
  });
  if (!rider) return { status: 'FAILED', reason: 'RIDER_NOT_FOUND' };

  // Rate limit: attempts are money, and a stuck rider mashing the button is
  // how a wallet empties overnight.
  const attemptsUsedToday =
    rider.lastVerificationAt && rider.lastVerificationAt >= startOfUtcDay()
      ? rider.verificationAttempts
      : 0;
  if (attemptsUsedToday >= MAX_ATTEMPTS_PER_DAY) {
    return {
      status: 'FAILED',
      reason: 'TOO_MANY_ATTEMPTS',
      retryAfterHours: 24,
    };
  }

  // Our fault, not the rider's: do not spend an attempt or overwrite a verdict
  // the rider cannot have changed by trying again.
  if (!isDojahConfigured()) {
    logger.error('rider_verification_unconfigured', { riderId: rider.id });
    return {
      status: 'FAILED',
      reason: 'Verification is not configured. Please contact support.',
    };
  }

  const outcome = await verifyNinWithSelfie({
    nin: input.nin,
    selfieBase64: input.selfieBase64,
    claimedName: rider.user.fullName,
  });

  const result: RiderVerifyResult =
    outcome.band === 'PASS'
      ? { status: 'VERIFIED', score: outcome.score, fullName: outcome.fullName }
      : outcome.band === 'REVIEW'
        ? {
            status: 'PENDING_REVIEW',
            reason: outcome.reason,
            score: outcome.score,
            fullName: outcome.fullName,
          }
        : {
            status: 'FAILED',
            reason: outcome.reason,
            score: outcome.score,
            fullName: outcome.fullName,
          };

  // Network faults and provider-side errors are not the rider's failed
  // attempt — Dojah refunds those, so the rider's cap should be refunded too.
  const providerFault = outcome.reason
    ? /^(NETWORK_ERROR|UNAUTHORIZED|WALLET_EMPTY|RATE_LIMITED|HTTP_\d+|UNREADABLE_RESPONSE|UPSTREAM_ERROR|DOJAH_NOT_CONFIGURED|NOT_CONFIGURED)$/.test(
        outcome.reason
      )
    : false;

  await record(rider.id, result, attemptsUsedToday + (providerFault ? 0 : 1));

  if (result.status === 'VERIFIED' && outcome.photo) {
    // Awaited so the rider sees their photo immediately, but a failure here
    // is swallowed inside storeRegistryPhoto and cannot undo the verdict.
    await storeRegistryPhoto(rider.id, outcome.photo);
  }

  return result;
}

async function record(riderId: string, result: RiderVerifyResult, attemptsAfter: number) {
  try {
    await prisma.rider.update({
      where: { id: riderId },
      data: {
        verificationStatus: result.status === 'PENDING_REVIEW' ? 'PENDING_REVIEW' : result.status,
        verificationReason: result.reason ?? null,
        verifiedName: result.fullName ?? undefined,
        faceMatchScore: result.score ?? undefined,
        verificationAttempts: attemptsAfter,
        lastVerificationAt: new Date(),
        ninVerifiedAt: result.status === 'VERIFIED' ? new Date() : null,
      },
    });
  } catch (error) {
    logger.error('rider_verification_write_failed', { riderId, error });
  }
}

/**
 * Store the registry portrait as the rider's avatar.
 *
 * Runs after the verdict is already written and can never fail the request: a
 * storage problem is a missing avatar, not a failed identity check. It also
 * never costs an attempt — the rider is not asked to verify again because
 * Cloudinary was briefly unhappy.
 *
 * The URL is a pointer to an image, so rider rows stay small. An inline data
 * URI here would be re-read by every call that loads a rider — including
 * prisma's include on login — which is what this replaces.
 */
async function storeRegistryPhoto(riderId: string, photoBase64: string) {
  try {
    const decoded = decodeImageBase64(photoBase64);
    if (!decoded) {
      logger.warn('rider_registry_photo_not_an_image', { riderId });
      return;
    }

    const uploaded = await uploadImageBuffer(decoded.buffer, {
      folder: '247sparkle/riders',
      width: 400,
      height: 400,
      crop: 'fill',
      gravity: 'face',
      contentType: decoded.mime,
    });

    // Only a real Cloudinary URL is worth storing. The upload helper falls
    // back to a data URI in development, which is exactly what this avoids.
    if (uploaded.simulated || uploaded.url.startsWith('data:')) {
      logger.info('rider_registry_photo_upload_simulated', { riderId });
      return;
    }

    await prisma.rider.update({
      where: { id: riderId },
      data: { facePhotoUrl: uploaded.url },
    });
    logger.info('rider_registry_photo_stored', { riderId, publicId: uploaded.publicId });
  } catch (error) {
    logger.error('rider_registry_photo_store_failed', { riderId, error });
  }
}

/** Admin decision on a PENDING_REVIEW case. */
export async function resolveRiderReview(
  riderId: string,
  decision: 'APPROVE' | 'REJECT',
  adminUserId: string
) {
  const status = decision === 'APPROVE' ? 'VERIFIED' : 'FAILED';
  await prisma.rider.update({
    where: { id: riderId },
    data: {
      verificationStatus: status,
      verificationReason:
        decision === 'APPROVE'
          ? 'Approved after manual review of a borderline face match'
          : 'Rejected after manual review of a borderline face match',
      ninVerifiedAt: decision === 'APPROVE' ? new Date() : null,
    },
  });
  await prisma.auditLog.create({
    data: {
      action: `RIDER_VERIFICATION_REVIEW_${decision}`,
      entityType: 'RIDER',
      entityId: riderId,
      userId: adminUserId,
      changes: JSON.stringify({ decision }),
    },
  });
  return { status };
}

/**
 * Clear today's attempt counter so a rider who genuinely needs another try —
 * bad lighting, a fixed camera, a NIN typo they have now corrected — is not
 * locked out until UTC midnight. Audited, because it removes a cost control.
 *
 * Deliberately does not touch verificationStatus: a FAILED verdict stays
 * FAILED until the next real check replaces it. Resetting the count must
 * never look like a pass.
 */
export async function resetRiderAttempts(
  riderId: string,
  adminUserId: string,
  note?: string
): Promise<{ verificationAttempts: number }> {
  const updated = await prisma.rider.update({
    where: { id: riderId },
    data: { verificationAttempts: 0, lastVerificationAt: null },
    select: { verificationAttempts: true },
  });

  await prisma.auditLog.create({
    data: {
      action: 'RIDER_VERIFICATION_ATTEMPTS_RESET',
      entityType: 'RIDER',
      entityId: riderId,
      userId: adminUserId,
      changes: JSON.stringify({ note: note ?? null }),
    },
  });

  logger.info('rider_verification_attempts_reset', { riderId, adminUserId });
  return updated;
}
