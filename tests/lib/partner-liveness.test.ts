import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// vi.mock is hoisted above every import, so the object it closes over has to
// exist before the imports run. vi.hoisted is the documented way to do that.
const logger = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock('@/lib/logger', () => ({ logger }));

vi.mock('@/lib/dojah', () => ({
  isDojahConfigured: vi.fn(() => true),
  verifyNinWithSelfie: vi.fn(),
}));

vi.mock('@/lib/cloudinary', () => ({
  isCloudinaryConfigured: vi.fn(() => true),
  uploadImageBuffer: vi.fn(),
}));

// A 1x1 JPEG header is enough for decodeImageBase64 to recognise the type.
const JPEG_BASE64 =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof' +
  'Hh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAA' +
  'AAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';

import { isDojahConfigured, verifyNinWithSelfie } from '@/lib/dojah';
import { isCloudinaryConfigured, uploadImageBuffer } from '@/lib/cloudinary';
import {
  checkPartnerLiveness,
  isProviderFault,
  noteSignupAttempt,
  resetSignupAttempts,
  storeSignupSelfie,
} from '@/lib/partner-liveness';

describe('partner signup liveness', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSignupAttempts();
    vi.mocked(isDojahConfigured).mockReturnValue(true);
    vi.mocked(isCloudinaryConfigured).mockReturnValue(true);
  });

  afterEach(() => {
    resetSignupAttempts();
  });

  describe('attempt limits', () => {
    it('allows the first three attempts for one email', () => {
      expect(noteSignupAttempt('a@example.com').allowed).toBe(true);
      expect(noteSignupAttempt('a@example.com').allowed).toBe(true);
      expect(noteSignupAttempt('a@example.com').allowed).toBe(true);
    });

    it('refuses the fourth, because every attempt is a paid Dojah call', () => {
      noteSignupAttempt('a@example.com');
      noteSignupAttempt('a@example.com');
      noteSignupAttempt('a@example.com');

      const fourth = noteSignupAttempt('a@example.com');
      expect(fourth.allowed).toBe(false);
      expect(fourth.retryAfterHours).toBe(24);
    });

    it('counts each email separately, so one abuser cannot lock out a real applicant', () => {
      noteSignupAttempt('a@example.com');
      noteSignupAttempt('a@example.com');
      noteSignupAttempt('a@example.com');

      expect(noteSignupAttempt('b@example.com').allowed).toBe(true);
    });

    it('forgets attempts after the window passes', () => {
      vi.useFakeTimers();
      try {
        noteSignupAttempt('a@example.com');
        noteSignupAttempt('a@example.com');
        noteSignupAttempt('a@example.com');
        expect(noteSignupAttempt('a@example.com').allowed).toBe(false);

        vi.advanceTimersByTime(24 * 60 * 60 * 1000 + 1);
        expect(noteSignupAttempt('a@example.com').allowed).toBe(true);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('liveness verdicts', () => {
    it('is VERIFIED when the face passes and keeps the name on record', async () => {
      vi.mocked(verifyNinWithSelfie).mockResolvedValue({
        band: 'PASS',
        verified: true,
        score: 91,
        fullName: 'Jane Ada Partner',
      });

      const verdict = await checkPartnerLiveness({
        nin: '12345678901',
        selfieBase64: JPEG_BASE64,
        claimedName: 'Jane Partner',
      });

      expect(verdict.result).toBe('VERIFIED');
      expect(verdict.verifiedName).toBe('Jane Ada Partner');
      expect(verdict.score).toBe(91);
    });

    it('is PENDING_REVIEW, not FAILED, when a human should look at the name', async () => {
      vi.mocked(verifyNinWithSelfie).mockResolvedValue({
        band: 'REVIEW',
        verified: false,
        score: 72,
        reason: 'NAME_MISMATCH: registry says "Jane Ada Partner"',
      });

      const verdict = await checkPartnerLiveness({
        nin: '12345678901',
        selfieBase64: JPEG_BASE64,
        claimedName: 'Jane Partner',
      });

      expect(verdict.result).toBe('PENDING_REVIEW');
      expect(verdict.reason).toContain('NAME_MISMATCH');
    });

    it('is FAILED with the provider reason when there is no match at all', async () => {
      vi.mocked(verifyNinWithSelfie).mockResolvedValue({
        band: 'FAIL',
        verified: false,
        score: 12,
        reason: 'NO_RECORD',
      });

      const verdict = await checkPartnerLiveness({
        nin: '12345678901',
        selfieBase64: JPEG_BASE64,
        claimedName: 'Jane Partner',
      });

      expect(verdict.result).toBe('FAILED');
      expect(verdict.reason).toBe('NO_RECORD');
    });

    it('never calls Dojah when it is not configured, and says so', async () => {
      vi.mocked(isDojahConfigured).mockReturnValue(false);

      const verdict = await checkPartnerLiveness({
        nin: '12345678901',
        selfieBase64: JPEG_BASE64,
        claimedName: 'Jane Partner',
      });

      expect(verdict.result).toBe('FAILED');
      expect(verdict.reason).toBe('NOT_CONFIGURED');
      expect(verifyNinWithSelfie).not.toHaveBeenCalled();
    });
  });

  describe('provider faults', () => {
    it('treats an unreachable provider as our problem, not a failed attempt', () => {
      expect(isProviderFault('NETWORK_ERROR')).toBe(true);
      expect(isProviderFault('WALLET_EMPTY')).toBe(true);
      expect(isProviderFault('HTTP_503')).toBe(true);
    });

    it('treats a genuine mismatch as the partner’s', () => {
      expect(isProviderFault('NAME_MISMATCH: registry says "Someone Else"')).toBe(false);
      expect(isProviderFault('NO_RECORD')).toBe(false);
      expect(isProviderFault(undefined)).toBe(false);
    });
  });

  describe('storing the selfie', () => {
    it('stores the captured frame and returns the CDN URL', async () => {
      vi.mocked(uploadImageBuffer).mockResolvedValue({
        url: 'https://res.cloudinary.com/demo/image/upload/v1/partner.jpg',
        publicId: 'partner',
        simulated: false,
      });

      const url = await storeSignupSelfie(JPEG_BASE64);

      expect(url).toBe('https://res.cloudinary.com/demo/image/upload/v1/partner.jpg');
      expect(uploadImageBuffer).toHaveBeenCalledWith(
        expect.any(Buffer),
        expect.objectContaining({ folder: '247sparkle/partners/signup-selfies' })
      );
    });

    it('returns null rather than writing a data URI into a URL column', async () => {
      vi.mocked(uploadImageBuffer).mockResolvedValue({
        url: 'data:image/jpeg;base64,abc',
        publicId: 'simulated',
        simulated: true,
      });

      expect(await storeSignupSelfie(JPEG_BASE64)).toBeNull();
    });

    it('returns null for something that is not an image at all', async () => {
      expect(await storeSignupSelfie('data:image/jpeg;base64,bm90YW5pbWFnZQ==')).toBeNull();
      expect(uploadImageBuffer).not.toHaveBeenCalled();
    });

    it('does not throw when storage fails, because signup must continue', async () => {
      vi.mocked(uploadImageBuffer).mockRejectedValue(new Error('cloudinary down'));

      await expect(storeSignupSelfie(JPEG_BASE64)).resolves.toBeNull();
    });
  });
});
