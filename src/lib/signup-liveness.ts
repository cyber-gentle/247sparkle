import { logger } from '@/lib/logger';
import { isDojahConfigured, verifyNinWithSelfie } from '@/lib/dojah';

/**
 * Liveness checks taken *during* signup, before the applicant has an account.
 *
 * A person filling in the partner or rider form has no row yet, so this
 * returns its findings to the caller and the signup route persists them
 * inside the same create that writes the account. A verdict can therefore
 * never attach to a row that failed to write, and a failed write can never
 * leave a verified account behind.
 *
 * The selfie is sent to Dojah to be compared and is not kept.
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
 * Match a live selfie against the NIN the applicant typed, and check the name
 * NIMC holds against the name as entered.
 *
 * Every role is judged by the same bands through verifyNinWithSelfie. A name
 * that does not match the record fails even when the face matches, and an admin
 * can still override it; a record with no name at all goes to a person.
 */
export async function checkSignupLiveness(input: {
  nin: string;
  selfieBase64: string;
  claimedName: string;
}): Promise<LivenessVerdict> {
  if (!isDojahConfigured()) {
    logger.error('signup_liveness_unconfigured');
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

/**
 * Provider faults are ours, not the applicant's: they cost nothing and must
 * not be recorded as a failed attempt the applicant cannot have caused.
 */
export function isProviderFault(reason: string | undefined): boolean {
  if (!reason) return false;
  return /^(NETWORK_ERROR|UNAUTHORIZED|WALLET_EMPTY|RATE_LIMITED|HTTP_\d+|UNREADABLE_RESPONSE|UPSTREAM_ERROR|DOJAH_NOT_CONFIGURED|NOT_CONFIGURED)$/.test(
    reason
  );
}
