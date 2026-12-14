import { createHmac } from 'crypto';

/**
 * One person, one account.
 *
 * Three things identify a person across the customer, rider and partner
 * signups: an email address, a phone number, and a NIN. Each is compared
 * here in a single normal form so that 08012345678 and +2348012345678 are the
 * same person, and ADA@example.com and ada@example.com are the same person.
 *
 * The NIN is the only one that cannot be compared directly: the value itself
 * is a government identifier we must not hold, so a keyed fingerprint stands
 * in for it. The fingerprint cannot be reversed into a NIN without the key,
 * and it is only ever used to answer "have we seen this person before?".
 */

/**
 * Emails are case-insensitive in the local part in practice, and the database
 * unique index is case-sensitive. Storing what the user typed and looking up
 * exactly what they type later means Ada@x.com and ada@x.com become two
 * accounts, and the second one cannot be found by whoever "owns" it.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Reduce a Nigerian mobile number to one canonical form: 234XXXXXXXXXX.
 *
 * Accepts what people actually type — 08012345678, 8012345678,
 * +2348012345678, +234 801 234 5678, 234-801-234-5678. Returns null when the
 * value cannot be a Nigerian mobile number, rather than guessing.
 *
 * Only the 07/08/09 prefixes and 080/081/070/090/091-style ranges are valid
 * for mobile; a landline is refused, because a phone number is being used as
 * a unique person identifier and a shared office landline is not one.
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;

  const digits = raw.replace(/[\s\-().]/g, '').replace(/^\+/, '');
  if (!/^\d+$/.test(digits)) return null;

  let local: string;
  if (digits.startsWith('234')) {
    local = digits.slice(3);
  } else if (digits.startsWith('0')) {
    local = digits.slice(1);
  } else {
    local = digits;
  }

  // 10 digits after the country code: first is 7, 8 or 9 for a mobile.
  if (!/^[789]\d{9}$/.test(local)) return null;

  return `234${local}`;
}

const NIN_PURPOSE = 'nin-fingerprint';

/**
 * A keyed, deterministic fingerprint of a NIN.
 *
 * Deterministic so the same NIN always produces the same fingerprint, which
 * is what makes a duplicate detectable. Keyed so the fingerprint is useless
 * to anyone who reads the database: reversing it requires JWT_SECRET, and a
 * fingerprint cannot be used to impersonate anyone at NIMC.
 *
 * Fails hard when JWT_SECRET is absent. A fingerprint keyed by a fallback
 * constant would silently stop detecting duplicates the moment the secret is
 * rotated or misconfigured — the same reasoning as certificate-token.ts.
 */
export function fingerprintNin(nin: string): string {
  const digits = nin.replace(/\D/g, '');
  if (digits.length !== 11) {
    throw new Error('A NIN fingerprint needs an 11-digit NIN');
  }

  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error(
      'JWT_SECRET environment variable is not set. NIN fingerprints cannot be derived securely.'
    );
  }

  return createHmac('sha256', secret).update(`${NIN_PURPOSE}:${digits}`).digest('base64url');
}

/** Safe wrapper for callers that would rather not throw mid-signup. */
export function tryFingerprintNin(nin: string): string | null {
  try {
    return fingerprintNin(nin);
  } catch {
    return null;
  }
}
