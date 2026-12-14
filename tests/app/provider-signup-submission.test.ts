import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  getOperatingDaysError,
  partnerSignupSchema,
  partnerSignupRequestSchema,
  riderSignupSchema,
} from '@/lib/provider-signup-validation';

// A base64 image the size of a phone selfie. The schema only bounds the
// length, so this stands in for a real capture without shipping one.
const SELFIE = 'data:image/jpeg;base64,' + 'A'.repeat(400) + '\n' + '/'.repeat(400);

const projectRoot = resolve(__dirname, '..', '..');
const riderSignupPage = resolve(projectRoot, 'src/app/rider/signup/page.tsx');
const partnerSignupPage = resolve(projectRoot, 'src/app/partner/signup/page.tsx');

describe('provider signup submission safeguards', () => {
  it.each([
    ['rider', riderSignupPage],
    ['partner', partnerSignupPage],
  ])(
    '%s signup uses client-side invalid-submission feedback before calling the protected API route',
    (_, pagePath) => {
      const source = readFileSync(pagePath, 'utf8');

      expect(source).toMatch(
        /<form\s+noValidate\s+onSubmit=\{handleSubmit\(onSubmit, onInvalid\)\}/
      );
      expect(source).toMatch(/method:\s*'POST'/);
      expect(source).toContain("mode: 'onBlur'");
      expect(source).toContain('shouldFocusError: true');
      expect(source).toContain('setFocus(firstInvalidField)');
      expect(source).toContain('aria-invalid');
      expect(source).toContain('role="alert"');
    }
  );

  it.each([
    ['rider', riderSignupPage],
    ['partner', partnerSignupPage],
  ])('%s signup renders password inputs through the shared PasswordField component', (_, page) => {
    const source = readFileSync(page, 'utf8');

    expect(source).toContain("from '@/components/ui/PasswordField'");
    expect(source).toContain('matchValue={passwordValue}');
    expect(source).not.toContain('type="password"');
  });

  it('requires rider and partner passwords of at least 8 characters', () => {
    const riderBase = {
      fullName: 'John Rider',
      email: 'rider@example.com',
      phone: '08012345678',
      address: '14 Upu Road, Otukpo',
      nin: '12345678901',
      selfie: SELFIE,
    };
    const partnerBase = {
      businessName: 'Sparkle Laundry Hub',
      ownerName: 'Jane Partner',
      email: 'partner@example.com',
      phone: '08012345678',
      address: '24 Commercial Avenue, Otukpo',
      nin: '12345678901',
      selfie: SELFIE,
      cacNumber: '1261103',
      openingTime: '08:00',
      closingTime: '18:00',
    };

    const shortRider = riderSignupSchema.safeParse({
      ...riderBase,
      password: 'pass123',
      confirmPassword: 'pass123',
    });
    const shortPartner = partnerSignupSchema.safeParse({
      ...partnerBase,
      password: 'pass123',
      confirmPassword: 'pass123',
    });

    expect(shortRider.success).toBe(false);
    expect(shortPartner.success).toBe(false);
    if (!shortRider.success) {
      expect(shortRider.error.issues.map((issue) => issue.message)).toContain(
        'Password must be at least 8 characters'
      );
    }
    if (!shortPartner.success) {
      expect(shortPartner.error.issues.map((issue) => issue.message)).toContain(
        'Password must be at least 8 characters'
      );
    }

    expect(
      riderSignupSchema.safeParse({
        ...riderBase,
        password: 'pass1234',
        confirmPassword: 'pass1234',
      }).success
    ).toBe(true);
    expect(
      partnerSignupSchema.safeParse({
        ...partnerBase,
        nin: '12345678901',
        selfie: SELFIE,
        cacNumber: '1261103',
        password: 'pass1234',
        confirmPassword: 'pass1234',
      }).success
    ).toBe(true);
  });

  it('requires partners to choose at least one operating day before their application is sent', () => {
    expect(getOperatingDaysError([])).toBe('Select at least one day your business is open.');
    expect(getOperatingDaysError(['Mon'])).toBeNull();
  });

  it('rejects blank and whitespace-only rider application fields', () => {
    const result = riderSignupSchema.safeParse({
      fullName: ' ',
      email: ' ',
      phone: ' ',
      address: ' ',
      password: '',
      confirmPassword: '',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.message)).toContain('Full name is required');
      expect(result.error.issues.map((issue) => issue.message)).toContain(
        'Pickup-area address is required'
      );
      expect(result.error.issues.map((issue) => issue.message)).toContain('Password is required');
    }
  });

  it('rejects blank partner profile, schedule, and credential fields', () => {
    const result = partnerSignupSchema.safeParse({
      businessName: ' ',
      ownerName: ' ',
      email: ' ',
      phone: ' ',
      address: ' ',
      nin: '',
      selfie: '',
      openingTime: '',
      closingTime: '',
      password: '',
      confirmPassword: '',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.message)).toContain(
        'Business name is required'
      );
      expect(result.error.issues.map((issue) => issue.message)).toContain('Owner name is required');
      expect(result.error.issues.map((issue) => issue.message)).toContain(
        'Business address is required'
      );
      expect(result.error.issues.map((issue) => issue.message)).toContain(
        'Take a live selfie to continue'
      );
      // A NIN card image is still not collected — the number is, and it is
      // checked against a live face rather than a scan of a card.
      expect(result.error.issues.map((issue) => issue.message)).toContain('NIN is required');
      expect(result.error.issues.map((issue) => issue.message)).not.toContain(
        'National Identity Card (NIN) photo is required'
      );
      expect(result.error.issues.map((issue) => issue.message)).toContain('Password is required');
    }
  });

  it('rejects partner signup requests without an operating day', () => {
    expect(
      partnerSignupRequestSchema.safeParse({
        businessName: '247Sparkle Partner',
        ownerName: 'Business Owner',
        email: 'partner@example.com',
        phone: '08012345678',
        address: '1 Main Street, Otukpo',
        ownerPhotoUrl: 'https://res.cloudinary.com/demo/image/upload/v1/owner.jpg',
        openingTime: '08:00',
        closingTime: '17:00',
        password: 'password123',
        confirmPassword: 'password123',
        daysOfOpening: [],
      }).success
    ).toBe(false);
  });

  it('accepts a rider signup carrying a live selfie and a NIN', () => {
    const result = riderSignupSchema.safeParse({
      fullName: 'John Rider',
      email: 'rider@example.com',
      phone: '08012345678',
      address: '14 Upu Road, Otukpo',
      nin: '12345678901',
      selfie: SELFIE,
      password: 'password123',
      confirmPassword: 'password123',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.nin).toBe('12345678901');
      // The upload is gone: there is one image, and the camera took it.
      expect('facePhotoUrl' in result.data).toBe(false);
    }
  });

  it('requires a rider selfie and a NIN, as partner signup does', () => {
    const base = {
      fullName: 'John Rider',
      email: 'rider@example.com',
      phone: '08012345678',
      address: '14 Upu Road, Otukpo',
      password: 'password123',
      confirmPassword: 'password123',
    };

    const missing = riderSignupSchema.safeParse(base);
    expect(missing.success).toBe(false);
    if (!missing.success) {
      const messages = missing.error.issues.map((i) => i.message);
      expect(messages).toContain('NIN is required');
      expect(messages).toContain('Take a live selfie to continue');
    }
  });

  it('refuses a phone that is not a Nigerian mobile number', () => {
    const result = riderSignupSchema.safeParse({
      fullName: 'John Rider',
      email: 'rider@example.com',
      phone: '12345',
      address: '14 Upu Road, Otukpo',
      nin: '12345678901',
      selfie: SELFIE,
      password: 'password123',
      confirmPassword: 'password123',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((i) => i.message)).toContain(
        'Enter a valid Nigerian mobile number, e.g. 08012345678'
      );
    }
  });

  it('accepts the phone formats people actually type, and stores the email lower-cased', () => {
    const result = riderSignupSchema.safeParse({
      fullName: 'John Rider',
      email: '  Rider@Example.COM ',
      phone: '+234 801 234 5678',
      address: '14 Upu Road, Otukpo',
      nin: '12345678901',
      selfie: SELFIE,
      password: 'password123',
      confirmPassword: 'password123',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe('rider@example.com');
    }
  });

  it('accepts a partner signup carrying a live selfie and a CAC number', () => {
    const result = partnerSignupRequestSchema.safeParse({
      businessName: 'Sparkle Laundry Hub',
      ownerName: 'Jane Partner',
      email: 'partner@example.com',
      phone: '08012345678',
      address: '24 Commercial Avenue, Otukpo',
      nin: '12345678901',
      selfie: SELFIE,
      cacNumber: '1261103',
      openingTime: '08:00',
      closingTime: '18:00',
      daysOfOpening: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      password: 'password123',
      confirmPassword: 'password123',
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.nin).toBe('12345678901');
      expect(result.data.cacNumber).toBe('1261103');
      // The uploaded photo is gone: there is one image, and the camera took it.
      expect('ownerPhotoUrl' in result.data).toBe(false);
    }
  });

  it('requires a selfie, because the upload it replaced is gone', () => {
    const base = {
      businessName: 'Sparkle Laundry Hub',
      ownerName: 'Jane Partner',
      email: 'partner@example.com',
      phone: '08012345678',
      address: '24 Commercial Avenue, Otukpo',
      nin: '12345678901',
      cacNumber: '1261103',
      openingTime: '08:00',
      closingTime: '18:00',
      daysOfOpening: ['Mon', 'Tue', 'Wed'],
      password: 'password123',
      confirmPassword: 'password123',
    };

    const missingSelfie = partnerSignupRequestSchema.safeParse(base);
    expect(missingSelfie.success).toBe(false);
    if (!missingSelfie.success) {
      expect(missingSelfie.error.issues.map((i) => i.message)).toContain(
        'Take a live selfie to continue'
      );
    }
  });

  it('refuses a NIN that is not eleven digits', () => {
    const result = partnerSignupRequestSchema.safeParse({
      businessName: 'Sparkle Laundry Hub',
      ownerName: 'Jane Partner',
      email: 'partner@example.com',
      phone: '08012345678',
      address: '24 Commercial Avenue, Otukpo',
      nin: '12345',
      selfie: SELFIE,
      cacNumber: '1261103',
      openingTime: '08:00',
      closingTime: '18:00',
      daysOfOpening: ['Mon'],
      password: 'password123',
      confirmPassword: 'password123',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((i) => i.message)).toContain('Enter your 11-digit NIN');
    }
  });

  it('requires the CAC number, which is what proves the business exists', () => {
    const result = partnerSignupRequestSchema.safeParse({
      businessName: 'Sparkle Laundry Hub',
      ownerName: 'Jane Partner',
      email: 'partner@example.com',
      phone: '08012345678',
      address: '24 Commercial Avenue, Otukpo',
      nin: '12345678901',
      selfie: SELFIE,
      openingTime: '08:00',
      closingTime: '18:00',
      daysOfOpening: ['Mon'],
      password: 'password123',
      confirmPassword: 'password123',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((i) => i.message)).toContain(
        'CAC registration number is required'
      );
    }
  });

  it('rejects a CAC number that is not digits', () => {
    const result = partnerSignupRequestSchema.safeParse({
      businessName: 'Sparkle Laundry Hub',
      ownerName: 'Jane Partner',
      email: 'partner@example.com',
      phone: '08012345678',
      address: '24 Commercial Avenue, Otukpo',
      nin: '12345678901',
      selfie: SELFIE,
      cacNumber: 'RC1261103',
      openingTime: '08:00',
      closingTime: '18:00',
      daysOfOpening: ['Mon'],
      password: 'password123',
      confirmPassword: 'password123',
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((i) => i.message)).toContain(
        'Enter the RC or BN number as digits'
      );
    }
  });
});
