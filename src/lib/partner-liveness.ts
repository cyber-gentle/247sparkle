import { logger } from '@/lib/logger';
import { isCloudinaryConfigured, uploadImageBuffer } from '@/lib/cloudinary';
import { decodeImageBase64 } from '@/lib/image-bytes';
import { isDojahConfigured, verifyNinWithSelfie } from '@/lib/dojah';

/**
 * Liveness checks taken *during* signup, before the partner has an account.
 *
 * The rider flow can verify itself after login because there is a rider row
 * to write a verdict onto. A person filling in the partner form has no row
 * yet, so this returns its findings to the caller and the signup route
 * persists them inside the same transaction that creates the account. A
 * verdict can therefore never attach to a partner row that failed to write,
 * and a failed write can never leave a verified account behind.
 *
 * Neither function throws. A provider outage becomes a stated reason, because
 * signup continues either way and the reason is what an admin acts on.
 */

export type LivenessVerdict = {
  /** VERIFIED = face matched the NIN. PENDING_REVIEW = a human should look. */
  result: 'VERIFIED' | 'PENDING_REVIEW' | 'FAILED';
  /** Machine-readable cause, e.g. NAME_MISMATCH or WALLET_EMPTY. */
  reason?: string;
  /** Name as NIMC has it, which is what admin needs to compare. */
  verifiedName?: string;
  /** 0–100 face-match score from Dojah. */
  score?: number;
};

export type CacVerdict = {
  result: 'VERIFIED' | 'FAILED';
  reason?: string;
  /** Registered name exactly as the CAC returned it. */
  companyName?: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * In-memory attempt counter for signup liveness.
 *
 * Signup has no account to hang a counter on, and Dojah charges per call, so
 * an uncapped endpoint is a way to empty the wallet from a script. This is
 * process-local: it resets on deploy and is not shared across instances. That
 * is acceptable because the route is also behind the auth rate limit; the
 * counter exists to stop one browser retrying in a loop, not to be the only
 * defence.
 */
const attempts = new Map<string, { count: number; resetAt: number }>();

const MAX_ATTEMPTS_PER_DAY = 3;

export function noteSignupAttempt(key: string): { allowed: boolean; retryAfterHours?: number } {
  const now = Date.now();
  const entry = attempts.get(key);

  if (!entry || entry.resetAt <= now) {
    attempts.set(key, { count: 1, resetAt: now + DAY_MS });
    return { allowed: true };
  }

  if (entry.count >= MAX_ATTEMPTS_PER_DAY) {
    return { allowed: false, retryAfterHours: 24 };
  }

  entry.count += 1;
  return { allowed: true };
}

/** Test-only: clear the counters so one test cannot leak into the next. */
export function resetSignupAttempts(): void {
  attempts.clear();
}

/**
 * Match a live selfie against the NIN the partner typed, and check the name
 * NIMC holds against the owner's name as entered.
 *
 * The name comparison uses the rider helper's bands through verifyNinWithSelfie,
 * so a partner is judged by the same threshold a rider is. A partner whose
 * claimed name does not match comes back REVIEW rather than FAILED when the
 * face itself matched: the mismatch may be a maiden name or a spelling, which
 * is a human's call to make, not a regex's.
 */
export async function checkPartnerLiveness(input: {
  nin: string;
  selfieBase64: string;
  claimedName: string;
}): Promise<LivenessVerdict> {
  if (!isDojahConfigured()) {
    logger.error('partner_liveness_unconfigured');
    return { result: 'FAILED', reason: 'NOT_CONFIGURED' };
  }

  const outcome = await verifyNinWithSelfie({
    nin: input.nin,
    selfieBase64: input.selfieBase64,
    claimedName: input.claimedName,
  });

  if (outcome.band === 'PASS') {
    return {
      result: 'VERIFIED',
      verifiedName: outcome.fullName,
      score: outcome.score,
    };
  }

  return {
    result: outcome.band === 'REVIEW' ? 'PENDING_REVIEW' : 'FAILED',
    reason: outcome.reason,
    verifiedName: outcome.fullName,
    score: outcome.score,
  };
}

/** Provider faults cost the partner nothing, so they must not eat an attempt. */
export function isProviderFault(reason: string | undefined): boolean {
  if (!reason) return false;
  return /^(NETWORK_ERROR|UNAUTHORIZED|WALLET_EMPTY|RATE_LIMITED|HTTP_\d+|UNREADABLE_RESPONSE|UPSTREAM_ERROR|DOJAH_NOT_CONFIGURED|NOT_CONFIGURED)$/.test(
    reason
  );
}

/**
 * Store the selfie the partner actually took.
 *
 * This is the only photo of the owner we will have until an admin re-verifies,
 * so a failure here must not block signup — it is logged and signup carries on.
 * Returns null when storage is unavailable or simulated, rather than writing a
 * data: URI into a column that expects a CDN URL.
 */
export async function storeSignupSelfie(selfieBase64: string): Promise<string | null> {
  const decoded = decodeImageBase64(selfieBase64);
  if (!decoded) {
    logger.warn('partner_signup_selfie_not_an_image');
    return null;
  }

  if (!isCloudinaryConfigured()) {
    logger.info('partner_signup_selfie_upload_skipped_unconfigured');
    return null;
  }

  try {
    const uploaded = await uploadImageBuffer(decoded.buffer, {
      folder: '247sparkle/partners/signup-selfies',
      width: 400,
      height: 400,
      crop: 'fill',
      gravity: 'face',
      contentType: decoded.mime,
    });

    if (uploaded.simulated || uploaded.url.startsWith('data:')) {
      logger.info('partner_signup_selfie_upload_simulated');
      return null;
    }

    logger.info('partner_signup_selfie_stored', { publicId: uploaded.publicId });
    return uploaded.url;
  } catch (error) {
    logger.error('partner_signup_selfie_store_failed', { error });
    return null;
  }
}
