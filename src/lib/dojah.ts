import { logger } from '@/lib/logger';
import { decodeImageBase64 } from '@/lib/image-bytes';

/**
 * Dojah identity verification.
 *
 * Two checks, both Nigerian government registries:
 *   - CAC   — is the business real, and is it still active?
 *   - NIN   — is the person real, and does the name match?
 *
 * Deliberately provider-shaped like `src/lib/email.ts`: it reports outcomes
 * rather than throwing, so a verification outage delays an approval instead of
 * breaking signup. Every refusal is logged with the reason.
 *
 * Nothing in here ever logs an NIN or a raw provider payload: the NIN is a
 * government identifier and the payload contains a photo.
 */

const LIVE_BASE = 'https://api.dojah.io';
const SANDBOX_BASE = 'https://sandbox.dojah.io';

/** A stuck lookup must not hang a signup. The selfie check sends and compares photos. */
const LOOKUP_TIMEOUT_MS = 15_000;
const SELFIE_TIMEOUT_MS = 45_000;

/** Sandbox is the default: running against live burns wallet credit. */
function baseUrl(): string {
  const configured = process.env.DOJAH_BASE_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  return process.env.DOJAH_ENV === 'live' ? LIVE_BASE : SANDBOX_BASE;
}

function appId(): string | undefined {
  return process.env.DOJAH_APP_ID?.trim() || undefined;
}

function secretKey(): string | undefined {
  return process.env.DOJAH_SECRET_KEY?.trim() || undefined;
}

export function isDojahConfigured(): boolean {
  return Boolean(appId() && secretKey());
}

export function dojahEnvironment(): 'live' | 'sandbox' | 'none' {
  if (!isDojahConfigured()) return 'none';
  return baseUrl().includes('sandbox') ? 'sandbox' : 'live';
}

async function dojahGet<T>(path: string, params: Record<string, string>): Promise<DojahResult<T>> {
  const app = appId();
  const secret = secretKey();
  if (!app || !secret) {
    return { found: false, reason: 'NOT_CONFIGURED' };
  }

  const url = new URL(path, baseUrl());
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: {
        // PascalCase `AppId`. Lower-case forms return 401 with correct keys.
        AppId: app,
        // The secret key goes in raw — not as `Bearer <key>`.
        Authorization: secret,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
  } catch (error) {
    logger.error('dojah_network_error', { path, error });
    return { found: false, reason: 'NETWORK_ERROR' };
  }

  if (!response.ok) {
    // Map the documented codes to something a human can act on. Nothing here
    // includes the request URL, because it carries the NIN.
    const reason =
      response.status === 401
        ? 'UNAUTHORIZED'
        : response.status === 402
          ? 'WALLET_EMPTY'
          : response.status === 404
            ? 'NOT_FOUND'
            : response.status === 424
              ? 'UPSTREAM_UNAVAILABLE'
              : response.status === 429
                ? 'RATE_LIMITED'
                : `HTTP_${response.status}`;
    logger.warn('dojah_lookup_refused', { path, status: response.status, reason });
    return { found: false, reason };
  }

  try {
    const body = (await response.json()) as { entity?: T };
    return { found: true, entity: body.entity };
  } catch (error) {
    logger.error('dojah_unreadable_response', { path, error });
    return { found: false, reason: 'UNREADABLE_RESPONSE' };
  }
}

export type DojahResult<T> =
  { found: true; entity: T | undefined } | { found: false; reason: string };

/** Credit left for live checks, in naira. Null when Dojah will not say. */
export async function dojahBalance(): Promise<number | null> {
  const result = await dojahGet<{ wallet_balance?: string | number }>('/api/v1/balance', {});
  const balance = result.found ? Number(result.entity?.wallet_balance ?? NaN) : NaN;
  return Number.isFinite(balance) ? balance : null;
}

// ---------------------------------------------------------------- name matching

/**
 * Does `claimed` refer to the same person/company as `actual`?
 *
 * Registry names are inconsistent in ways that are not fraud: extra middle
 * names, "LIMITED" vs "LTD", punctuation, casing, doubled spaces. Rejecting
 * those would block honest partners, which is how a verification system gets
 * switched off in practice.
 *
 * The rule: every word the applicant gave must appear in the official record,
 * in any order. Extra official words are allowed. One-letter typos are
 * tolerated on words of 5+ characters. A missing word is a mismatch — that is
 * the case worth blocking.
 */
export function namesAlign(claimed: string, actual: string | undefined): boolean {
  if (!actual) return false;

  const normalise = (value: string) =>
    value
      .toUpperCase()
      // Apostrophes join a word rather than split it: O'BRIEN and OBRIEN are
      // the same name, but "O BRIEN" is two words and matches nothing.
      .replace(/['’`]/g, '')
      .replace(/[^A-Z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const IGNORED = new Set(['LTD', 'LIMITED', 'PLC', 'NIG', 'NIGERIA', 'ENTERPRISES', 'VENTURES']);

  const toWords = (value: string) =>
    normalise(value)
      .split(' ')
      .filter((w) => w && !IGNORED.has(w));

  const official = toWords(actual);
  const submitted = toWords(claimed);
  if (submitted.length === 0) return false;

  const oneTypoApart = (a: string, b: string) => {
    if (a === b) return true;
    // Only tolerate a slip in a long word; "KEN" vs "BEN" must not pass.
    if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
    let diff = 0;
    const [long, short] = a.length >= b.length ? [a, b] : [b, a];
    let i = 0;
    let j = 0;
    while (i < long.length && j < short.length) {
      if (long[i] === short[j]) {
        i += 1;
        j += 1;
        continue;
      }
      diff += 1;
      if (diff > 1) return false;
      i += 1;
    }
    return true;
  };

  // Every submitted word must find an official word, and each official word
  // may only be used once — so "KEMI KEMI" cannot match a single "KEMI".
  const taken = new Set<number>();
  for (const word of submitted) {
    const idx = official.findIndex(
      (candidate, i) => !taken.has(i) && oneTypoApart(word, candidate)
    );
    if (idx === -1) return false;
    taken.add(idx);
  }
  return true;
}

// ---------------------------------------------------------------- CAC (business)

export type CacVerification = {
  verified: boolean;
  /** Why it failed, in words an admin can act on. */
  reason?: string;
  companyName?: string;
  status?: string;
};

export type CacEntity = {
  company_name?: string;
  status?: string;
  rc_number?: string;
  type_of_company?: string;
};

/**
 * Verify a business against the CAC registry.
 *
 * A successful HTTP call is not a successful verification: Dojah returns
 * `status: "Not Active"` for a deregistered company, and the registered name
 * may not be the name the partner gave. All three must line up.
 */
export async function verifyCompany(input: {
  rcNumber: string;
  companyType?: string;
  claimedName: string;
}): Promise<CacVerification> {
  if (!isDojahConfigured()) return { verified: false, reason: 'DOJAH_NOT_CONFIGURED' };

  const rcNumber = input.rcNumber.replace(/\D/g, '');
  if (rcNumber.length < 4) return { verified: false, reason: 'INVALID_RC_NUMBER' };

  const result = await dojahGet<CacEntity>('/api/v1/kyc/cac/basic', {
    rc_number: rcNumber,
    company_type: input.companyType?.trim() || 'BUSINESS_NAME',
  });

  if (!result.found) return { verified: false, reason: result.reason };
  const entity = result.entity;
  if (!entity) return { verified: false, reason: 'NO_RECORD' };

  const status = (entity.status ?? '').trim();
  const companyName = (entity.company_name ?? '').trim();

  if (!companyName) return { verified: false, reason: 'NO_COMPANY_NAME', status };
  if (!/^active$/i.test(status)) {
    // "Not Active", "Inactive", "Deregistered" — all mean the same thing here.
    return { verified: false, reason: `NOT_ACTIVE: ${status || 'unknown'}`, companyName, status };
  }
  if (!namesAlign(input.claimedName, companyName)) {
    return {
      verified: false,
      reason: `NAME_MISMATCH: registry says "${companyName}"`,
      companyName,
      status,
    };
  }

  logger.info('dojah_cac_verified', { rcNumber });
  return { verified: true, companyName, status };
}

// ---------------------------------------------------------------- NIN (person)

export type NinVerification = {
  verified: boolean;
  reason?: string;
  fullName?: string;
};

export type NinEntity = {
  first_name?: string;
  middle_name?: string;
  last_name?: string;
  surname?: string;
  date_of_birth?: string;
  birthdate?: string;
  gender?: string;
};

/**
 * Verify a person against the NIMC record for their NIN.
 *
 * The NIN itself is never logged or persisted by this function. Only the
 * outcome and the official name come back.
 */
export async function verifyPerson(input: {
  nin: string;
  claimedName: string;
}): Promise<NinVerification> {
  if (!isDojahConfigured()) return { verified: false, reason: 'DOJAH_NOT_CONFIGURED' };

  const nin = input.nin.replace(/\D/g, '');
  if (nin.length !== 11) return { verified: false, reason: 'INVALID_NIN' };

  const result = await dojahGet<NinEntity>('/api/v1/kyc/nin', { nin });

  if (!result.found) return { verified: false, reason: result.reason };
  const entity = result.entity;
  if (!entity) return { verified: false, reason: 'NO_RECORD' };

  const officialName = [entity.first_name, entity.middle_name, entity.last_name ?? entity.surname]
    .filter(Boolean)
    .join(' ')
    .trim();

  if (!officialName) return { verified: false, reason: 'NO_NAME_ON_RECORD' };

  if (!namesAlign(input.claimedName, officialName)) {
    return {
      verified: false,
      reason: `NAME_MISMATCH: registry says "${officialName}"`,
      fullName: officialName,
    };
  }

  logger.info('dojah_nin_verified', {});
  return { verified: true, fullName: officialName };
}

// ------------------------------------------------- NIN + selfie (one call)

/** Score bands for a selfie-vs-NIN match. Dojah's default is 90, too strict. */
export const LIVENESS_PASS_SCORE = 75;
export const LIVENESS_REVIEW_SCORE = 60;

export type NinSelfieEntity = {
  nin?: string;
  firstname?: string;
  first_name?: string;
  surname?: string;
  last_name?: string;
  middle_name?: string;
  gender?: string;
  birthdate?: string;
  date_of_birth?: string;
  selfie_verification?: { confidence_value?: number; match?: boolean };
};

export type NinSelfieResult = {
  /** PASS = good enough to approve. REVIEW = a human should look. FAIL = no. */
  band: 'PASS' | 'REVIEW' | 'FAIL';
  verified: boolean;
  score?: number;
  reason?: string;
  fullName?: string;
};

/**
 * Verify a person by NIN *and* match their selfie against the NIMC photo.
 *
 * One call, one charge. Dojah's own threshold defaults to 90 and would fail
 * honest riders on a cheap phone camera, so it is set to the review floor
 * here and the three-way decision is made from the score instead:
 *
 *   >= 75  PASS    — verified
 *   60-74  REVIEW  — a human decides, with the score in front of them
 *   < 60   FAIL    — no
 *
 * The band is the difference between a usable system and one that rejects
 * people for bad lighting.
 */
export async function verifyNinWithSelfie(input: {
  nin: string;
  selfieBase64: string;
  claimedName?: string;
}): Promise<NinSelfieResult> {
  if (!isDojahConfigured())
    return { band: 'FAIL', verified: false, reason: 'DOJAH_NOT_CONFIGURED' };

  const nin = input.nin.replace(/\D/g, '');
  if (nin.length !== 11) return { band: 'FAIL', verified: false, reason: 'INVALID_NIN' };

  // A completed check is billed whatever the outcome, so a payload that is
  // not actually an image is refused here rather than paid for. Detection is
  // on the bytes, not the declared type: this accepts JPEG, PNG and WEBP and
  // nothing else.
  const decodedSelfie = decodeImageBase64(input.selfieBase64);
  if (!decodedSelfie) return { band: 'FAIL', verified: false, reason: 'NO_SELFIE' };

  const app = appId();
  const secret = secretKey();
  if (!app || !secret) return { band: 'FAIL', verified: false, reason: 'NOT_CONFIGURED' };

  let response: Response;
  try {
    response = await fetch(new URL('/api/v1/kyc/nin/verify', baseUrl()), {
      method: 'POST',
      headers: {
        AppId: app,
        Authorization: secret,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        nin,
        selfie_image: decodedSelfie.buffer.toString('base64'),
        // Below Dojah's 90 default: the banding above is the real decision.
        threshold: LIVENESS_REVIEW_SCORE,
      }),
      signal: AbortSignal.timeout(SELFIE_TIMEOUT_MS),
    });
  } catch (error) {
    logger.error('dojah_nin_selfie_network_error', { error });
    return { band: 'FAIL', verified: false, reason: 'NETWORK_ERROR' };
  }

  if (!response.ok) {
    const reason =
      response.status === 401
        ? 'UNAUTHORIZED'
        : response.status === 402
          ? 'WALLET_EMPTY'
          : response.status === 429
            ? 'RATE_LIMITED'
            : `HTTP_${response.status}`;
    logger.warn('dojah_nin_selfie_refused', { status: response.status, reason });
    return { band: 'FAIL', verified: false, reason };
  }

  let entity: NinSelfieEntity | undefined;
  try {
    entity = ((await response.json()) as { entity?: NinSelfieEntity }).entity;
  } catch (error) {
    logger.error('dojah_nin_selfie_unreadable', { error });
    return { band: 'FAIL', verified: false, reason: 'UNREADABLE_RESPONSE' };
  }
  if (!entity) return { band: 'FAIL', verified: false, reason: 'NO_RECORD' };

  const score = Number(entity.selfie_verification?.confidence_value ?? 0);
  const fullName = [
    entity.firstname ?? entity.first_name,
    entity.middle_name,
    entity.surname ?? entity.last_name,
  ]
    .filter(Boolean)
    .join(' ')
    .trim();

  // The selfie matched a face — but is it the right face? A NIN belonging to
  // someone else passes the face match against ITS OWN photo, so the name on
  // the record must also line up with the rider's account.
  if (input.claimedName && fullName && !namesAlign(input.claimedName, fullName)) {
    return {
      band: 'FAIL',
      verified: false,
      score,
      fullName,
      reason: `NAME_MISMATCH: registry says "${fullName}"`,
    };
  }

  // With no name on the record there is nothing to say whose NIN it is, so a
  // matching face is not enough by itself.
  if (input.claimedName && !fullName && score >= LIVENESS_REVIEW_SCORE) {
    return {
      band: 'REVIEW',
      verified: false,
      score,
      reason:
        'The face matches, but no name came back for this NIN, so a person has to check the ID.',
    };
  }

  if (score >= LIVENESS_PASS_SCORE) {
    logger.info('dojah_nin_selfie_pass', { score });
    return {
      band: 'PASS',
      verified: true,
      score,
      fullName,
    };
  }

  if (score >= LIVENESS_REVIEW_SCORE) {
    logger.info('dojah_nin_selfie_review', { score });
    return {
      band: 'REVIEW',
      verified: false,
      score,
      fullName,
      reason: `Borderline face match (${score.toFixed(0)}/100) — needs a human look`,
    };
  }

  return {
    band: 'FAIL',
    verified: false,
    score,
    fullName,
    reason: `Face did not match the NIN photo (${score.toFixed(0)}/100)`,
  };
}
