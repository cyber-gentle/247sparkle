import { describe, expect, it } from 'vitest';
import { fingerprintNin, normalizeEmail, normalizePhone, tryFingerprintNin } from '@/lib/identity';

describe('identity normalisation', () => {
  describe('emails', () => {
    it('lower-cases and trims, because the unique index is case-sensitive', () => {
      expect(normalizeEmail('  Ada@Example.COM ')).toBe('ada@example.com');
    });

    it('maps two spellings to one value', () => {
      expect(normalizeEmail('ADA@x.com')).toBe(normalizeEmail('ada@x.com'));
    });
  });

  describe('phone numbers', () => {
    it('reduces every format people type to 234XXXXXXXXXX', () => {
      const expected = '2348012345678';
      expect(normalizePhone('08012345678')).toBe(expected);
      expect(normalizePhone('8012345678')).toBe(expected);
      expect(normalizePhone('2348012345678')).toBe(expected);
      expect(normalizePhone('+2348012345678')).toBe(expected);
      expect(normalizePhone('+234 801 234 5678')).toBe(expected);
      expect(normalizePhone('0801-234-5678')).toBe(expected);
      expect(normalizePhone('(0801) 234 5678')).toBe(expected);
    });

    it('accepts the 070/080/081/090/091 mobile ranges', () => {
      expect(normalizePhone('07012345678')).toBe('2347012345678');
      expect(normalizePhone('08112345678')).toBe('2348112345678');
      expect(normalizePhone('09112345678')).toBe('2349112345678');
    });

    it('refuses anything that is not a Nigerian mobile', () => {
      expect(normalizePhone('12345')).toBeNull();
      expect(normalizePhone('0123456789')).toBeNull(); // landline: shared, not a person
      expect(normalizePhone('0801234567')).toBeNull(); // too short
      expect(normalizePhone('080123456789')).toBeNull(); // too long
      expect(normalizePhone('06012345678')).toBeNull(); // 06 is a landline range
      expect(normalizePhone('abc')).toBeNull();
      expect(normalizePhone('')).toBeNull();
      expect(normalizePhone(null)).toBeNull();
      expect(normalizePhone(undefined)).toBeNull();
    });
  });

  describe('NIN fingerprint', () => {
    it('is deterministic, so a second signup with the same NIN is detectable', () => {
      expect(fingerprintNin('12345678901')).toBe(fingerprintNin('12345678901'));
    });

    it('separates different NINs', () => {
      expect(fingerprintNin('12345678901')).not.toBe(fingerprintNin('12345678902'));
    });

    it('tolerates formatting in the NIN', () => {
      expect(fingerprintNin('123 456 78901')).toBe(fingerprintNin('12345678901'));
    });

    it('is not the NIN itself, and carries no digits of it', () => {
      const fp = fingerprintNin('12345678901');
      expect(fp).not.toContain('12345678901');
      expect(fp).not.toMatch(/\d{11}/);
    });

    it('refuses a NIN that is not eleven digits rather than fingerprinting it', () => {
      expect(() => fingerprintNin('12345')).toThrow(/11-digit/);
      expect(tryFingerprintNin('12345')).toBeNull();
    });
  });
});
